import { AlertTriangle, CheckCircle2, Clock, RefreshCw } from 'lucide-react';

export type StatusVariant =
  | 'Scheduled'
  | 'Confirmed'
  | 'Available'
  | 'Modified'
  | 'Conflict'
  | 'Unavailable'
  | 'Resolved'
  | 'Unresolved'
  | 'No Impact';

interface StatusBadgeProps {
  status: StatusVariant;
  compact?: boolean;
}

const STYLE_MAP: Record<StatusVariant, { className: string; icon: typeof Clock }> = {
  Scheduled: {
    className: 'bg-[#EFF6FF] text-[#1D4ED8] border-[#BFDBFE]',
    icon: Clock,
  },
  Confirmed: {
    className: 'bg-[#F0FDF4] text-[#15803D] border-[#BBF7D0]',
    icon: CheckCircle2,
  },
  Available: {
    className: 'bg-[#F0FDF4] text-[#15803D] border-[#BBF7D0]',
    icon: CheckCircle2,
  },
  Resolved: {
    className: 'bg-[#F0FDF4] text-[#15803D] border-[#BBF7D0]',
    icon: CheckCircle2,
  },
  Modified: {
    className: 'bg-[#FFFBEB] text-[#B45309] border-[#FDE68A]',
    icon: RefreshCw,
  },
  'No Impact': {
    className: 'bg-[#F1F5F9] text-[#475569] border-[#CBD5E1]',
    icon: CheckCircle2,
  },
  Conflict: {
    className: 'bg-[#FEF2F2] text-[#B91C1C] border-[#FECACA]',
    icon: AlertTriangle,
  },
  Unavailable: {
    className: 'bg-[#FEF2F2] text-[#B91C1C] border-[#FECACA]',
    icon: AlertTriangle,
  },
  Unresolved: {
    className: 'bg-[#FEF2F2] text-[#B91C1C] border-[#FECACA]',
    icon: AlertTriangle,
  },
};

export function StatusBadge({ status, compact = false }: StatusBadgeProps) {
  const cfg = STYLE_MAP[status];
  const Icon = cfg.icon;
  return (
    <span
      className={`inline-flex items-center gap-1.5 border rounded font-medium whitespace-nowrap shrink-0 ${
        compact ? 'px-1.5 py-0.5 text-[11px]' : 'px-2 py-0.5 text-xs'
      } ${cfg.className}`}
    >
      <Icon className="w-3 h-3 shrink-0" aria-hidden="true" />
      <span>{status}</span>
    </span>
  );
}
