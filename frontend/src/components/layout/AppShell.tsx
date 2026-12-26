"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  LayoutDashboard,
  Trophy,
  BookOpen,
  FlaskConical,
  Users,
  FileCode2,
  PlayCircle,
  Table2,
  BarChart3,
  ScrollText,
  Settings,
  PanelLeftClose,
  PanelLeftOpen,
  LogOut,
  Lock,
  Globe,
  Menu,
  X,
  Scale,
  PenTool,
  Home,
} from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";
import { useContest } from "@/contexts/ContestContext";
import { ROLE_LABELS } from "@/lib/verdicts";
import type { UserRole } from "@/lib/types";

interface NavItem {
  href: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  minRole: UserRole;
}

const NAV_ITEMS: NavItem[] = [
  { href: "/home", label: "Trang chủ", icon: Home, minRole: "contestant" },
  { href: "/", label: "Tổng quan", icon: LayoutDashboard, minRole: "contestant" },
  { href: "/contests", label: "Kỳ thi", icon: Trophy, minRole: "teacher" },
  { href: "/problems", label: "Đề thi", icon: BookOpen, minRole: "contestant" },
  { href: "/testcases", label: "Bộ test", icon: FlaskConical, minRole: "teacher" },
  { href: "/contestants", label: "Thí sinh", icon: Users, minRole: "teacher" },
  { href: "/submissions", label: "Bài nộp", icon: FileCode2, minRole: "contestant" },
  { href: "/judging", label: "Chấm bài", icon: PlayCircle, minRole: "teacher" },
  { href: "/scoreboard", label: "Bảng điểm", icon: Table2, minRole: "contestant" },
  { href: "/whiteboard", label: "Bảng viết", icon: PenTool, minRole: "contestant" },
  { href: "/reports", label: "Báo cáo", icon: BarChart3, minRole: "teacher" },
  { href: "/logs", label: "Nhật ký", icon: ScrollText, minRole: "teacher" },
  { href: "/settings", label: "Cài đặt", icon: Settings, minRole: "teacher" },
];

export function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const { user, loading, logout, hasRole } = useAuth();
  const { contests, activeContest, setActiveContestId } = useContest();
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);

  useEffect(() => {
    if (!loading && !user && pathname !== "/login") {
      router.replace("/login");
    }
  }, [loading, user, pathname, router]);

  if (pathname === "/login") {
    return <>{children}</>;
  }

  if (loading || !user) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#F8F7F2] text-[#78716C]">
        Đang khởi tạo TouchTechJudge...
      </div>
    );
  }

  const visibleNav = NAV_ITEMS.filter((item) => hasRole(item.minRole));

  const renderNavLinks = (isMobile = false) => (
    <nav className="flex-1 overflow-y-auto px-2.5 py-3 space-y-1">
      {visibleNav.map((item) => {
        const active =
          item.href === "/" ? pathname === "/" : pathname.startsWith(item.href);
        const Icon = item.icon;
        return (
          <Link
            key={item.href}
            href={item.href}
            onClick={() => isMobile && setMobileOpen(false)}
            title={collapsed && !isMobile ? item.label : undefined}
            className={`flex items-center gap-3 rounded-[8px] px-3 py-2.5 text-[15px] font-medium transition-colors ${
              active
                ? "bg-[#F3E5DD] text-[#9B3F26]"
                : "text-[#292524] hover:bg-[#F8F7F2]"
            }`}
          >
            <Icon className={`h-5 w-5 shrink-0 ${active ? "text-[#9B3F26]" : "text-[#78716C]"}`} />
            {(!collapsed || isMobile) && (
              <span className="truncate">
                {user.role === "contestant" && item.href === "/problems" ? "Làm bài thi" : item.label}
              </span>
            )}
          </Link>
        );
      })}
    </nav>
  );

  return (
    <div className="min-h-screen flex bg-[#F8F7F2] text-[#292524]">
      {/* Desktop Sidebar */}
      <aside
        className={`hidden lg:flex flex-col border-r border-[#DED9CE] bg-white transition-all duration-200 shrink-0 sticky top-0 h-screen ${
          collapsed ? "w-[74px]" : "w-[248px]"
        }`}
      >
        <div className="flex items-center justify-between px-4 h-16 border-b border-[#DED9CE]">
          <Link href="/" className="flex items-center gap-2.5 min-w-0">
            <div className="h-9 w-9 rounded-[10px] bg-[#9B3F26] text-white flex items-center justify-center shrink-0">
              <Scale className="h-5 w-5" />
            </div>
            {!collapsed && (
              <div className="min-w-0">
                <div className="font-bold text-[16px] leading-tight text-[#292524] truncate">
                  TouchTechJudge
                </div>
                <div className="text-[11.5px] text-[#78716C] truncate">
                  Chính xác · Công bằng
                </div>
              </div>
            )}
          </Link>
          <button
            onClick={() => setCollapsed((c) => !c)}
            className="p-1.5 rounded-[8px] text-[#78716C] hover:bg-[#F3E5DD] hover:text-[#9B3F26] cursor-pointer"
            title={collapsed ? "Mở rộng menu" : "Thu gọn menu"}
            aria-label="Thu gọn hoặc mở rộng sidebar"
          >
            {collapsed ? <PanelLeftOpen className="h-4 w-4" /> : <PanelLeftClose className="h-4 w-4" />}
          </button>
        </div>

        {renderNavLinks(false)}

        <div className="border-t border-[#DED9CE] p-3">
          {!collapsed ? (
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <div className="text-[14px] font-semibold text-[#292524] truncate">
                  {user.full_name}
                </div>
                <div className="text-[12px] text-[#78716C] truncate">
                  {ROLE_LABELS[user.role] || user.role}
                </div>
              </div>
              <button
                onClick={() => {
                  logout();
                  router.replace("/login");
                }}
                className="p-2 rounded-[8px] text-[#78716C] hover:bg-[#FEF2F2] hover:text-[#DC2626] cursor-pointer"
                title="Đăng xuất"
              >
                <LogOut className="h-4 w-4" />
              </button>
            </div>
          ) : (
            <button
              onClick={() => {
                logout();
                router.replace("/login");
              }}
              className="w-full flex justify-center p-2 rounded-[8px] text-[#78716C] hover:bg-[#FEF2F2] hover:text-[#DC2626] cursor-pointer"
              title="Đăng xuất"
            >
              <LogOut className="h-4 w-4" />
            </button>
          )}
        </div>
      </aside>

      {/* Mobile Drawer Sidebar */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div className="fixed inset-0 bg-[#292524]/30" onClick={() => setMobileOpen(false)} />
          <div className="relative z-10 w-[264px] bg-white h-full border-r border-[#DED9CE] flex flex-col">
            <div className="flex items-center justify-between px-4 h-16 border-b border-[#DED9CE]">
              <div className="flex items-center gap-2.5">
                <div className="h-9 w-9 rounded-[10px] bg-[#9B3F26] text-white flex items-center justify-center">
                  <Scale className="h-5 w-5" />
                </div>
                <span className="font-bold text-[16px]">TouchTechJudge</span>
              </div>
              <button onClick={() => setMobileOpen(false)} className="p-1.5 text-[#78716C]">
                <X className="h-5 w-5" />
              </button>
            </div>
            {renderNavLinks(true)}
          </div>
        </div>
      )}

      {/* Main Content Column */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Top Bar with Active Contest Context */}
        <header className="sticky top-0 z-30 h-16 bg-white border-b border-[#DED9CE] px-4 sm:px-6 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0 flex-1">
            <button
              onClick={() => setMobileOpen(true)}
              className="lg:hidden p-2 rounded-[8px] border border-[#DED9CE] text-[#292524]"
              aria-label="Mở menu"
            >
              <Menu className="h-5 w-5" />
            </button>

            <div className="flex items-center gap-2 min-w-0 max-w-xl flex-1">
              <span className="hidden sm:inline text-[13.5px] font-medium text-[#78716C] shrink-0">
                Kỳ thi đang chọn:
              </span>
              <select
                value={activeContest?.id || ""}
                onChange={(e) => setActiveContestId(e.target.value)}
                className="w-full max-w-md rounded-[8px] border border-[#DED9CE] bg-[#F8F7F2] px-3 py-1.5 text-[14.5px] font-medium text-[#292524] focus:border-[#9B3F26] focus:outline-none truncate"
                aria-label="Chọn kỳ thi làm việc"
              >
                {contests.length === 0 && <option value="">Chưa có kỳ thi nào</option>}
                {contests.map((c) => (
                  <option key={c.id} value={c.id}>
                    [{c.code}] {c.name}
                  </option>
                ))}
              </select>
            </div>

            {activeContest && (
              <div className="hidden md:flex items-center gap-1.5 shrink-0">
                {activeContest.is_locked && (
                  <span className="inline-flex items-center gap-1 rounded-[8px] bg-[#FEF2F2] border border-[#FECACA] text-[#DC2626] px-2 py-0.5 text-[12.5px] font-medium">
                    <Lock className="h-3.5 w-3.5" /> Đã khóa
                  </span>
                )}
                {activeContest.is_published && (
                  <span className="inline-flex items-center gap-1 rounded-[8px] bg-[#ECFDF3] border border-[#BBF7D0] text-[#16A34A] px-2 py-0.5 text-[12.5px] font-medium">
                    <Globe className="h-3.5 w-3.5" /> Đã công bố
                  </span>
                )}
              </div>
            )}
          </div>

          <div className="flex items-center gap-2 shrink-0 text-[13.5px] text-[#78716C]">
            <span className="hidden sm:inline rounded-[8px] bg-[#F3E5DD] text-[#9B3F26] px-2.5 py-1 font-medium">
              {ROLE_LABELS[user.role] || user.role}
            </span>
          </div>
        </header>

        <main className="flex-1 p-4 sm:p-6 max-w-[1600px] w-full mx-auto">
          {children}
        </main>
      </div>
    </div>
  );
}
