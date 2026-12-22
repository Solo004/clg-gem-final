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

const NAV_ITEMS: Array<{ id: NavPage; label: string; icon: typeof LayoutDashboard }> = [
  { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { id: 'timetable', label: "Today's Timetable", icon: CalendarDays },
  { id: 'disruptions', label: 'AI Disruption Desk', icon: Sparkles },
  { id: 'notifications', label: 'History & Notices', icon: BellRing },
  { id: 'resources', label: 'Faculty & Rooms', icon: Building2 },
];

const CREST_URL = '/src/assets/images/college_academic_crest_1797930842693.jpg';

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
  const content = (
    <div className="flex flex-col h-full bg-[#14284B] text-white border-r border-[#0C1A33]">
      <div className="h-[3px] w-full bg-[#C5A059] shrink-0" aria-hidden="true" />

      <div className="flex items-center justify-between px-5 py-5 border-b border-white/10">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-10 h-10 rounded-md overflow-hidden border border-[#C5A059]/40 bg-[#0C1A33] shrink-0 flex items-center justify-center">
            <img
              src={CREST_URL}
              alt="College academic crest"
              referrerPolicy="no-referrer"
              className="w-full h-full object-cover"
              onError={(e) => {
                (e.currentTarget as HTMLImageElement).style.display = 'none';
              }}
            />
          </div>
          <div className="min-w-0">
            <div className="font-display font-bold text-[17px] tracking-tight leading-tight text-white whitespace-nowrap truncate">
              ClassRescue
            </div>
            <div className="text-[11px] text-[#CBD5E1] leading-tight mt-0.5 truncate">
              Timetable Office
            </div>
          </div>
        </div>
        <button
          type="button"
          onClick={onCloseMobile}
          aria-label="Close navigation menu"
          className="lg:hidden p-1.5 rounded text-slate-300 hover:text-white hover:bg-white/10 transition-colors"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      <nav aria-label="Main navigation" className="flex-1 px-3 py-4 space-y-1 overflow-y-auto">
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
              className={`w-full flex items-center justify-between gap-2.5 px-3.5 py-2.5 rounded-md text-sm font-medium transition-colors text-left whitespace-nowrap ${
                active
                  ? 'bg-white text-[#14284B]'
                  : 'text-[#DCE4F0] hover:bg-white/10 hover:text-white'
              }`}
            >
              <span className="flex items-center gap-2.5 min-w-0">
                <Icon className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span className="truncate">{item.label}</span>
              </span>
              {count !== null && (
                <span
                  className={`font-mono text-[11px] font-semibold tabular-nums ${
                    active ? 'text-[#8C2332]' : 'text-[#FDE68A]'
                  }`}
                >
                  {count}
                </span>
              )}
            </button>
          );
        })}
      </nav>

      <div className="p-4 border-t border-white/10 space-y-3">
        <div className="text-[11px] text-[#B6C5DC] leading-relaxed">
          Department of Computer Engineering · Academic Coordinator Portal
        </div>
        <button
          type="button"
          onClick={onResetDemo}
          disabled={isResetting}
          className="w-full flex items-center justify-center gap-2 px-3 py-2 text-xs font-medium text-[#E2E8F0] border border-white/20 rounded-md hover:bg-white/10 hover:text-white transition-colors disabled:opacity-50 whitespace-nowrap"
        >
          <RotateCcw className={`w-3.5 h-3.5 ${isResetting ? 'animate-spin' : ''}`} aria-hidden="true" />
          <span>{isResetting ? 'Resetting…' : 'Reset Demo Timetable'}</span>
        </button>
      </div>
    </div>
  );

  return (
    <>
      <aside className="hidden lg:block w-[248px] shrink-0 h-screen sticky top-0">
        {content}
      </aside>

      {mobileOpen && (
        <div className="lg:hidden fixed inset-0 z-50 flex">
          <button
            type="button"
            aria-label="Close menu backdrop"
            onClick={onCloseMobile}
            className="fixed inset-0 bg-[#0C1A33]/60 backdrop-blur-[1px]"
          />
          <aside className="relative z-10 w-[268px] max-w-[85vw] h-full shadow-xl">
            {content}
          </aside>
        </div>
      )}
    </>
  );
}
