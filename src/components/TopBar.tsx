import { Menu, Plus } from 'lucide-react';
import type { NavPage } from './Sidebar';
import { formatDisplayDate } from '../utils/formatters';

interface TopBarProps {
  activePage: NavPage;
  date: string;
  onOpenMobileMenu: () => void;
  onQuickReport: () => void;
}

const PAGE_LABELS: Record<NavPage, { full: string; short: string }> = {
  dashboard: { full: 'Dashboard Overview', short: 'Dashboard' },
  timetable: { full: "Today's Timetable", short: 'Timetable' },
  disruptions: { full: 'AI Disruption Desk', short: 'Disruptions' },
  notifications: { full: 'History & Student Notices', short: 'Notices' },
  resources: { full: 'Faculty & Room Availability', short: 'Resources' },
};

export function TopBar({ activePage, date, onOpenMobileMenu, onQuickReport }: TopBarProps) {
  return (
    <header className="sticky top-0 z-30 h-16 bg-white border-b border-[#DCE3EE] px-4 sm:px-6 lg:px-8 flex items-center justify-between gap-4">
      <div className="flex items-center gap-3 min-w-0">
        <button
          type="button"
          onClick={onOpenMobileMenu}
          aria-label="Open navigation menu"
          className="lg:hidden p-2 -ml-2 rounded-md text-[#14284B] hover:bg-[#F1F5F9] transition-colors shrink-0"
        >
          <Menu className="w-5 h-5" />
        </button>

        <div className="flex items-center gap-2 text-sm min-w-0">
          <span className="hidden sm:inline text-[#64748B] whitespace-nowrap shrink-0">
            ClassRescue
          </span>
          <span className="hidden sm:inline text-[#CBD5E1]" aria-hidden="true">
            /
          </span>
          <h1 className="font-display font-semibold text-[#14284B] text-[15px] sm:text-base whitespace-nowrap truncate">
            <span className="sm:hidden">{PAGE_LABELS[activePage].short}</span>
            <span className="hidden sm:inline">{PAGE_LABELS[activePage].full}</span>
          </h1>
          <span className="hidden md:inline text-[#CBD5E1]" aria-hidden="true">
            ·
          </span>
          <span className="hidden md:inline text-xs font-mono text-[#64748B] tabular-nums whitespace-nowrap shrink-0">
            {formatDisplayDate(date)}
          </span>
        </div>
      </div>

      <button
        type="button"
        onClick={onQuickReport}
        className="inline-flex items-center gap-1.5 sm:gap-2 px-3 sm:px-4 py-2 text-xs sm:text-sm font-medium text-white bg-[#14284B] hover:bg-[#1D3766] rounded-md transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#14284B]"
      >
        <Plus className="w-4 h-4 shrink-0" aria-hidden="true" />
        <span className="sm:hidden">Report</span>
        <span className="hidden sm:inline">Report Disruption</span>
      </button>
    </header>
  );
}
