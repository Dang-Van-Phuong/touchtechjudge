"use client";

import React, { useEffect } from "react";
import {
  CheckCircle2,
  XCircle,
  Clock,
  Cpu,
  AlertTriangle,
  AlertOctagon,
  FileWarning,
  Loader2,
  Ban,
  MinusCircle,
  Sparkles,
  ServerCrash,
  X,
  RefreshCw,
} from "lucide-react";
import { getVerdictMeta } from "@/lib/verdicts";

export function Button({
  variant = "primary",
  size = "md",
  className = "",
  loading = false,
  disabled,
  children,
  ...props
}: React.ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: "primary" | "secondary" | "soft" | "danger" | "ghost";
  size?: "sm" | "md" | "lg";
  loading?: boolean;
}) {
  const base =
    "inline-flex items-center justify-center gap-2 font-medium transition-colors rounded-[8px] cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed whitespace-nowrap";
  const sizes = {
    sm: "text-[13.5px] px-3 py-1.5",
    md: "text-[14.5px] px-4 py-2",
    lg: "text-[15.5px] px-5 py-2.5",
  };
  const variants = {
    primary: "bg-[#9B3F26] text-white hover:bg-[#80331F] border border-transparent",
    secondary: "bg-white text-[#292524] border border-[#DED9CE] hover:bg-[#F8F7F2]",
    soft: "bg-[#F3E5DD] text-[#9B3F26] hover:bg-[#ead5c8] border border-transparent",
    danger: "bg-[#DC2626] text-white hover:bg-[#b91c1c] border border-transparent",
    ghost: "bg-transparent text-[#78716C] hover:text-[#292524] hover:bg-[#F3E5DD]/50 border border-transparent",
  };
  return (
    <button
      className={`${base} ${sizes[size]} ${variants[variant]} ${className}`}
      disabled={disabled || loading}
      {...props}
    >
      {loading && <Loader2 className="h-4 w-4 animate-spin" />}
      {children}
    </button>
  );
}

export function Card({
  className = "",
  children,
}: {
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <div className={`bg-white border border-[#DED9CE] rounded-[12px] ${className}`}>
      {children}
    </div>
  );
}

export function PageHeader({
  title,
  subtitle,
  actions,
}: {
  title: string;
  subtitle?: string;
  actions?: React.ReactNode;
}) {
  return (
    <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 mb-5">
      <div>
        <h1 className="text-[26px] sm:text-[28px] font-bold tracking-tight text-[#292524] leading-tight">
          {title}
        </h1>
        {subtitle && (
          <p className="text-[15px] text-[#78716C] mt-1">{subtitle}</p>
        )}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2 no-print">{actions}</div>}
    </div>
  );
}

export function VerdictBadge({
  verdict,
  compact = false,
}: {
  verdict: string;
  compact?: boolean;
}) {
  const meta = getVerdictMeta(verdict);
  const iconCls = "h-3.5 w-3.5 shrink-0";
  const renderIcon = () => {
    switch (verdict) {
      case "AC":
        return <CheckCircle2 className={iconCls} />;
      case "PC":
        return <Sparkles className={iconCls} />;
      case "WA":
        return <XCircle className={iconCls} />;
      case "TLE":
        return <Clock className={iconCls} />;
      case "MLE":
        return <Cpu className={iconCls} />;
      case "RE":
        return <AlertOctagon className={iconCls} />;
      case "CE":
        return <FileWarning className={iconCls} />;
      case "PE":
      case "OLE":
        return <AlertTriangle className={iconCls} />;
      case "IE":
        return <ServerCrash className={iconCls} />;
      case "Judging":
        return <Loader2 className={`${iconCls} animate-spin`} />;
      case "Cancelled":
        return <Ban className={iconCls} />;
      default:
        return <MinusCircle className={iconCls} />;
    }
  };

  return (
    <span
      title={meta.labelVi}
      style={{
        color: meta.color,
        backgroundColor: meta.bg,
        borderColor: meta.border,
      }}
      className="inline-flex items-center gap-1.5 rounded-[8px] border px-2 py-0.5 text-[13px] font-semibold tabular-nums"
    >
      {renderIcon()}
      <span>{compact ? meta.code : meta.shortLabel}</span>
    </span>
  );
}

export function Drawer({
  open,
  onClose,
  title,
  subtitle,
  widthClass = "max-w-2xl",
  children,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  widthClass?: string;
  children: React.ReactNode;
}) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex justify-end no-print">
      <div
        className="fixed inset-0 bg-[#292524]/30 transition-opacity"
        onClick={onClose}
      />
      <div
        className={`relative z-10 flex h-full w-full ${widthClass} flex-col bg-white border-l border-[#DED9CE] shadow-lg`}
      >
        <div className="flex items-start justify-between gap-4 border-b border-[#DED9CE] px-6 py-4 bg-[#F8F7F2]/60">
          <div className="min-w-0">
            <h2 className="text-[19px] font-bold text-[#292524] truncate">{title}</h2>
            {subtitle && (
              <p className="text-[14px] text-[#78716C] mt-0.5 truncate">{subtitle}</p>
            )}
          </div>
          <button
            onClick={onClose}
            className="rounded-[8px] p-1.5 text-[#78716C] hover:bg-[#F3E5DD] hover:text-[#9B3F26] cursor-pointer"
            aria-label="Đóng"
          >
            <X className="h-5 w-5" />
          </button>
        </div>
        <div className="flex-1 overflow-y-auto px-6 py-5">{children}</div>
      </div>
    </div>
  );
}

export function LoadingState({ message = "Đang tải dữ liệu..." }: { message?: string }) {
  return (
    <Card className="p-10 flex flex-col items-center justify-center text-center gap-3">
      <Loader2 className="h-7 w-7 animate-spin text-[#9B3F26]" />
      <p className="text-[15px] text-[#78716C]">{message}</p>
    </Card>
  );
}

export function EmptyState({
  icon,
  title,
  description,
  action,
}: {
  icon?: React.ReactNode;
  title: string;
  description: string;
  action?: React.ReactNode;
}) {
  return (
    <Card className="p-10 flex flex-col items-center justify-center text-center gap-3">
      {icon && (
        <div className="h-12 w-12 rounded-[12px] bg-[#F3E5DD] text-[#9B3F26] flex items-center justify-center">
          {icon}
        </div>
      )}
      <h3 className="text-[17px] font-semibold text-[#292524]">{title}</h3>
      <p className="text-[14.5px] text-[#78716C] max-w-md">{description}</p>
      {action && <div className="mt-2">{action}</div>}
    </Card>
  );
}

export function ErrorState({
  message,
  onRetry,
}: {
  message: string;
  onRetry?: () => void;
}) {
  return (
    <Card className="p-8 border-[#DC2626]/30 bg-[#FEF2F2]/40 flex flex-col items-center justify-center text-center gap-3">
      <AlertOctagon className="h-8 w-8 text-[#DC2626]" />
      <p className="text-[15px] font-medium text-[#292524]">{message}</p>
      {onRetry && (
        <Button variant="secondary" size="sm" onClick={onRetry}>
          <RefreshCw className="h-4 w-4" />
          Thử lại
        </Button>
      )}
    </Card>
  );
}

export const inputClass =
  "w-full rounded-[8px] border border-[#DED9CE] bg-white px-3.5 py-2 text-[15px] text-[#292524] placeholder:text-[#78716C]/70 focus:border-[#9B3F26] focus:outline-none focus:ring-2 focus:ring-[#9B3F26]/15";

export const labelClass = "block text-[14px] font-medium text-[#292524] mb-1.5";
