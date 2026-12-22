import { useState } from 'react';
import { Menu, Plus, RotateCcw } from 'lucide-react';
import { NAV_ITEMS, type NavPage } from './Sidebar';
import { formatDisplayDate } from '../utils/formatters';

interface TopBarProps {
  activePage: NavPage;
  date: string;
  onNavigate: (page: NavPage) => void;
  onOpenMobileMenu: () => void;
  onQuickReport: () => void;
  onResetDemo: () => void;
  isResetting: boolean;
  conflictCount: number;
  notificationCount: number;
}

const JSPM_LOGO_URL = '/assets/jspm_logo.jpeg';
const RSCOE_LOGO_URL = '/assets/rscoe_logo.png';

const PAGE_LABELS: Record<NavPage, string> = {
  dashboard: 'Dashboard',
  timetable: "Today's Timetable",
  disruptions: 'AI Disruption Desk',
  notifications: 'History & Notices',
  resources: 'Faculty & Rooms',
};

export function TopBar({
  activePage,
  date,
  onNavigate,
  onOpenMobileMenu,
  onQuickReport,
  onResetDemo,
  isResetting,
  conflictCount,
  notificationCount,
}: TopBarProps) {
  const [jspmImgFailed, setJspmImgFailed] = useState(false);
  const [rscoeImgFailed, setRscoeImgFailed] = useState(false);

  return (
    <>
      {/* Official Institutional College Banner */}
      <header className="w-full bg-white border-b-2 border-[#8A3A3A]">
        <div className="max-w-[1380px] mx-auto px-3 sm:px-6 lg:px-8 py-2.5 sm:py-3 flex items-center justify-between gap-2 sm:gap-5">
          {/* Left JSPM Emblem */}
          <div className="w-12 sm:w-16 md:w-[88px] shrink-0 flex items-center justify-start">
            {!jspmImgFailed ? (
              <img
                src={JSPM_LOGO_URL}
                alt="JSPM Emblem"
                referrerPolicy="no-referrer"
                onError={() => setJspmImgFailed(true)}
                className="h-11 sm:h-14 md:h-[68px] w-auto object-contain"
              />
            ) : (
              <div className="h-11 w-11 sm:h-14 sm:w-14 rounded-md border border-[#8A3A3A]/30 bg-[#FBF6F6] text-[#8A3A3A] font-bold text-xs flex items-center justify-center">
                JSPM
              </div>
            )}
          </div>

          {/* Center Institutional Text Stack */}
          <div className="flex-1 text-center min-w-0 px-1">
            <div className="text-[11px] sm:text-xs font-bold text-[#111827] leading-tight">
              JSPM&apos;s
            </div>
            <div className="text-[13px] sm:text-[17px] md:text-[20px] font-bold text-[#111827] leading-tight tracking-[-0.01em] mt-0.5">
              Rajarshi Shahu College of Engineering, Tathawade Pune-33
            </div>
            <div className="hidden sm:block text-[11px] md:text-xs text-[#374151] leading-snug mt-0.5">
              (An Empowered Autonomous Institute Affiliated to Savitribai Phule Pune University, Pune)
            </div>
            <div className="text-[11px] sm:text-[13px] md:text-[14px] font-bold text-[#111827] leading-tight mt-0.5">
              Department of Computer Engineering
            </div>
          </div>

          {/* Right RSCOE Emblem */}
          <div className="w-12 sm:w-16 md:w-[88px] shrink-0 flex items-center justify-end">
            {!rscoeImgFailed ? (
              <img
                src={RSCOE_LOGO_URL}
                alt="RSCOE Logo"
                referrerPolicy="no-referrer"
                onError={() => setRscoeImgFailed(true)}
                className="h-11 sm:h-14 md:h-[68px] w-auto object-contain"
              />
            ) : (
              <div className="h-11 w-11 sm:h-14 sm:w-14 rounded-md border border-[#8A3A3A]/30 bg-[#FBF6F6] text-[#8A3A3A] font-bold text-xs flex items-center justify-center">
                RSCOE
              </div>
            )}
          </div>
        </div>
      </header>

      {/* Sticky Horizontal Portal Navigation Bar */}
      <nav
        aria-label="Primary navigation"
        className="sticky top-0 z-30 w-full bg-white border-b border-[#E5E7EB] shadow-[0_1px_2px_rgba(17,24,39,0.04)]"
      >
        <div className="max-w-[1380px] mx-auto px-3 sm:px-6 lg:px-8 h-12 flex items-center justify-between gap-3">
          {/* Mobile menu trigger + current page title */}
          <div className="flex md:hidden items-center gap-2 min-w-0">
            <button
              type="button"
              onClick={onOpenMobileMenu}
              aria-label="Open navigation menu"
              className="p-1.5 -ml-1 rounded-md text-[#8A3A3A] hover:bg-[#FBF6F6] transition-colors shrink-0"
            >
              <Menu className="w-5 h-5" />
            </button>
            <span className="font-semibold text-sm text-[#8A3A3A] truncate">
              {PAGE_LABELS[activePage]}
            </span>
            <span className="hidden sm:inline text-xs font-mono text-[#6B7280] tabular-nums whitespace-nowrap">
              · {formatDisplayDate(date)}
            </span>
          </div>

          {/* Desktop horizontal tabs */}
          <div className="hidden md:flex items-center h-full gap-0.5 lg:gap-1 overflow-x-auto min-w-0">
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
                  onClick={() => onNavigate(item.id)}
                  aria-current={active ? 'page' : undefined}
                  className={`h-full inline-flex items-center gap-1.5 lg:gap-2 px-2.5 lg:px-3.5 text-[13px] border-b-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    active
                      ? 'border-[#8A3A3A] text-[#8A3A3A] font-semibold bg-[#FBF6F6]/70'
                      : 'border-transparent text-[#374151] hover:text-[#8A3A3A] hover:bg-[#F9FAFB] font-medium'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  <span className="lg:hidden">{item.shortLabel}</span>
                  <span className="hidden lg:inline">{item.label}</span>
                  {count !== null && (
                    <span
                      className={`font-mono text-[10px] font-semibold tabular-nums px-1.5 py-0.5 rounded leading-none ${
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
          </div>

          {/* Right action controls */}
          <div className="flex items-center gap-2 shrink-0">
            <span className="hidden xl:inline text-[11px] font-mono text-[#6B7280] tabular-nums whitespace-nowrap mr-1">
              {formatDisplayDate(date)}
            </span>

            <button
              type="button"
              onClick={onResetDemo}
              disabled={isResetting}
              title="Reset demo timetable to initial schedule"
              className="hidden sm:inline-flex items-center gap-1.5 px-2.5 lg:px-3 py-1.5 text-xs font-medium text-[#8A3A3A] bg-white border border-[#8A3A3A] hover:bg-[#FBF6F6] rounded-md transition-colors disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <RotateCcw
                className={`w-3.5 h-3.5 shrink-0 ${isResetting ? 'animate-spin' : ''}`}
                aria-hidden="true"
              />
              <span className="hidden lg:inline">{isResetting ? 'Resetting…' : 'Reset Demo'}</span>
              <span className="lg:hidden">Reset</span>
            </button>

            <button
              type="button"
              onClick={onQuickReport}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-[#8A3A3A] hover:bg-[#722F2F] rounded-md transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#8A3A3A] cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span className="sm:hidden">Report</span>
              <span className="hidden sm:inline">Report Disruption</span>
            </button>
          </div>
        </div>
      </nav>
    </>
  );
}
