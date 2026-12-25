"use client";

import React, { useCallback, useEffect, useState } from "react";
import {
  Cpu,
  Users,
  Shield,
  Save,
  Plus,
  Trash2,
  CheckCircle2,
  AlertTriangle,
} from "lucide-react";
import { apiFetch } from "@/lib/api";
import type { LanguageConfig, User } from "@/lib/types";
import { ROLE_LABELS } from "@/lib/verdicts";
import { useAuth } from "@/contexts/AuthContext";
import { useToast } from "@/contexts/ToastContext";
import {
  Button,
  Card,
  Drawer,
  LoadingState,
  PageHeader,
  inputClass,
  labelClass,
} from "@/components/ui/Primitives";

interface SystemDiagnostics {
  app_name: string;
  version: string;
  sandbox_mode: string;
  bwrap_available: boolean;
  cpu_count: number;
  compile_timeout_sec: number;
  compile_memory_mb: number;
  max_output_mb: number;
  max_upload_size_mb: number;
  queue: { online_workers: number; total_workers: number; queue_length: number };
}

export default function SettingsPage() {
  const { hasRole } = useAuth();
  const { notify } = useToast();
  const isSuperAdmin = hasRole("super_admin");
  const isContestAdmin = hasRole("contest_admin");

  const [tab, setTab] = useState<"languages" | "users" | "sandbox">("languages");
  const [languages, setLanguages] = useState<LanguageConfig[]>([]);
  const [users, setUsers] = useState<User[]>([]);
  const [diag, setDiag] = useState<SystemDiagnostics | null>(null);
  const [loading, setLoading] = useState(true);
  const [userDrawer, setUserDrawer] = useState(false);

  const [newUser, setNewUser] = useState({
    username: "",
    email: "",
    full_name: "",
    password: "",
    role: "teacher",
    contestant_sbd: "",
  });

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [langs, sys] = await Promise.all([
        apiFetch<LanguageConfig[]>("/api/settings/languages"),
        apiFetch<SystemDiagnostics>("/api/settings/system"),
      ]);
      setLanguages(langs);
      setDiag(sys);
      if (isSuperAdmin) {
        const uList = await apiFetch<User[]>("/api/auth/users");
        setUsers(uList);
      }
    } catch (err) {
      notify("error", "Không thể tải cài đặt hệ thống", err instanceof Error ? err.message : "");
    } finally {
      setLoading(false);
    }
  }, [isSuperAdmin, notify]);

  useEffect(() => {
    load();
  }, [load]);

  const updateLang = async (lg: LanguageConfig) => {
    try {
      await apiFetch(`/api/settings/languages/${lg.code}`, {
        method: "PATCH",
        body: JSON.stringify({
          compiler_cmd: lg.compiler_cmd,
          compile_flags: lg.compile_flags,
          run_cmd: lg.run_cmd,
          is_enabled: lg.is_enabled,
          time_multiplier: Number(lg.time_multiplier),
          memory_bonus_mb: Number(lg.memory_bonus_mb),
        }),
      });
      notify("success", `Đã lưu cấu hình ngôn ngữ ${lg.name}`);
      load();
    } catch (err) {
      notify("error", "Lưu thất bại", err instanceof Error ? err.message : "");
    }
  };

  return (
    <div className="space-y-5">
      <PageHeader
        title="Cài đặt hệ thống & Phân quyền"
        subtitle="Cấu hình trình biên dịch, tham số thực thi, tài khoản phân quyền RBAC và kiểm tra Sandbox."
      />

      {/* Tabs */}
      <div className="flex flex-wrap gap-2">
        {[
          { key: "languages", label: "Trình biên dịch & Ngôn ngữ", icon: Cpu },
          ...(isSuperAdmin ? [{ key: "users", label: "Người dùng & Phân quyền", icon: Users }] : []),
          { key: "sandbox", label: "Sandbox & An toàn hệ thống", icon: Shield },
        ].map((t) => {
          const Icon = t.icon;
          const active = tab === t.key;
          return (
            <button
              key={t.key}
              onClick={() => setTab(t.key as "languages" | "users" | "sandbox")}
              className={`inline-flex items-center gap-2 rounded-[8px] px-4 py-2 text-[14.5px] font-medium cursor-pointer border transition-colors ${
                active
                  ? "bg-[#F3E5DD] text-[#9B3F26] border-[#9B3F26]/30"
                  : "bg-white text-[#292524] border-[#DED9CE] hover:bg-[#F8F7F2]"
              }`}
            >
              <Icon className="h-4 w-4" />
              {t.label}
            </button>
          );
        })}
      </div>

      {loading ? (
        <LoadingState />
      ) : tab === "languages" ? (
        <div className="space-y-4">
          {languages.map((lg, idx) => (
            <Card key={lg.code} className="p-5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-[13px] font-bold rounded bg-[#F3E5DD] text-[#9B3F26] px-2 py-0.5">
                      {lg.code}
                    </span>
                    <h3 className="text-[17px] font-bold text-[#292524]">{lg.name}</h3>
                  </div>
                  <p className="text-[13px] text-[#78716C] mt-1 font-mono">
                    Phiên bản phát hiện: {lg.detected_version}
                  </p>
                </div>
                <div className="flex items-center gap-3">
                  <label className="flex items-center gap-2 text-[14px] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={lg.is_enabled}
                      disabled={!isContestAdmin}
                      onChange={(e) => {
                        const copy = [...languages];
                        copy[idx] = { ...lg, is_enabled: e.target.checked };
                        setLanguages(copy);
                      }}
                      className="accent-[#9B3F26]"
                    />
                    Kích hoạt
                  </label>
                  {isContestAdmin && (
                    <Button size="sm" onClick={() => updateLang(lg)}>
                      <Save className="h-4 w-4" /> Lưu
                    </Button>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3">
                <div>
                  <label className={labelClass}>Trình biên dịch</label>
                  <input
                    value={lg.compiler_cmd}
                    disabled={!isContestAdmin}
                    onChange={(e) => {
                      const copy = [...languages];
                      copy[idx] = { ...lg, compiler_cmd: e.target.value };
                      setLanguages(copy);
                    }}
                    className={`${inputClass} font-mono text-[13.5px]`}
                  />
                </div>
                <div className="lg:col-span-2">
                  <label className={labelClass}>Cờ biên dịch (Compiler flags)</label>
                  <input
                    value={lg.compile_flags}
                    disabled={!isContestAdmin}
                    onChange={(e) => {
                      const copy = [...languages];
                      copy[idx] = { ...lg, compile_flags: e.target.value };
                      setLanguages(copy);
                    }}
                    className={`${inputClass} font-mono text-[13.5px]`}
                  />
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className={labelClass}>Hệ số TG</label>
                    <input
                      type="number"
                      step="0.5"
                      value={lg.time_multiplier}
                      disabled={!isContestAdmin}
                      onChange={(e) => {
                        const copy = [...languages];
                        copy[idx] = { ...lg, time_multiplier: Number(e.target.value) };
                        setLanguages(copy);
                      }}
                      className={inputClass}
                    />
                  </div>
                  <div>
                    <label className={labelClass}>+RAM (MB)</label>
                    <input
                      type="number"
                      step="16"
                      value={lg.memory_bonus_mb}
                      disabled={!isContestAdmin}
                      onChange={(e) => {
                        const copy = [...languages];
                        copy[idx] = { ...lg, memory_bonus_mb: Number(e.target.value) };
                        setLanguages(copy);
                      }}
                      className={inputClass}
                    />
                  </div>
                </div>
              </div>
            </Card>
          ))}
        </div>
      ) : tab === "users" && isSuperAdmin ? (
        <div className="space-y-4">
          <div className="flex justify-end">
            <Button size="sm" onClick={() => setUserDrawer(true)}>
              <Plus className="h-4 w-4" /> Tạo tài khoản mới
            </Button>
          </div>
          <Card className="overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-[14.5px] border-collapse">
                <thead className="bg-[#F8F7F2] border-b border-[#DED9CE] text-left text-[#78716C]">
                  <tr>
                    <th className="py-3 px-4 font-semibold">Tên đăng nhập</th>
                    <th className="py-3 px-3 font-semibold">Họ và tên</th>
                    <th className="py-3 px-3 font-semibold">Email</th>
                    <th className="py-3 px-3 font-semibold">Vai trò (RBAC)</th>
                    <th className="py-3 px-3 font-semibold">Trạng thái</th>
                    <th className="py-3 px-4 font-semibold text-right">Thao tác</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#DED9CE]">
                  {users.map((u) => (
                    <tr key={u.id} className="hover:bg-[#F8F7F2]/60">
                      <td className="py-2.5 px-4 font-mono font-semibold text-[#9B3F26]">{u.username}</td>
                      <td className="py-2.5 px-3 font-medium">{u.full_name}</td>
                      <td className="py-2.5 px-3 text-[#78716C]">{u.email}</td>
                      <td className="py-2.5 px-3">
                        <span className="rounded-[6px] bg-[#F3E5DD] text-[#9B3F26] px-2 py-0.5 text-[12.5px] font-medium">
                          {ROLE_LABELS[u.role] || u.role}
                        </span>
                      </td>
                      <td className="py-2.5 px-3">
                        <button
                          onClick={async () => {
                            try {
                              await apiFetch(`/api/auth/users/${u.id}`, {
                                method: "PATCH",
                                body: JSON.stringify({ is_active: !u.is_active }),
                              });
                              load();
                            } catch (err) {
                              notify("error", "Không thể đổi trạng thái", err instanceof Error ? err.message : "");
                            }
                          }}
                          className={`rounded-[6px] px-2 py-0.5 text-[12.5px] font-semibold cursor-pointer ${
                            u.is_active ? "bg-[#ECFDF3] text-[#16A34A]" : "bg-[#FEF2F2] text-[#DC2626]"
                          }`}
                        >
                          {u.is_active ? "Đang hoạt động" : "Đã khóa"}
                        </button>
                      </td>
                      <td className="py-2.5 px-4 text-right">
                        <Button
                          variant="ghost"
                          size="sm"
                          className="text-[#DC2626] hover:bg-[#FEF2F2]"
                          onClick={async () => {
                            try {
                              await apiFetch(`/api/auth/users/${u.id}`, { method: "DELETE" });
                              notify("success", `Đã xóa tài khoản ${u.username}`);
                              load();
                            } catch (err) {
                              notify("error", "Không thể xóa", err instanceof Error ? err.message : "");
                            }
                          }}
                        >
                          <Trash2 className="h-4 w-4" />
                        </Button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
        </div>
      ) : (
        diag && (
          <Card className="p-6 space-y-4">
            <div className="flex items-center gap-3">
              {diag.bwrap_available ? (
                <CheckCircle2 className="h-6 w-6 text-[#16A34A]" />
              ) : (
                <AlertTriangle className="h-6 w-6 text-[#D97706]" />
              )}
              <div>
                <h3 className="text-[18px] font-bold text-[#292524]">
                  Trạng thái Sandbox: {diag.bwrap_available ? "Bubblewrap (Linux Namespaces) Đang kích hoạt" : "Chưa phát hiện Bubblewrap"}
                </h3>
                <p className="text-[14px] text-[#78716C]">
                  Cách ly PID, Network (--unshare-net), Mount (read-only OS, ẩn thư mục host & .env), IPC, UTS và giới hạn rlimits cho mọi bài nộp và Custom Checker.
                </p>
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-[14px]">
              <div className="rounded-[8px] border border-[#DED9CE] bg-[#F8F7F2] p-3">
                <div className="text-[#78716C]">Phiên bản</div>
                <div className="font-bold mt-1">{diag.app_name} v{diag.version}</div>
              </div>
              <div className="rounded-[8px] border border-[#DED9CE] bg-[#F8F7F2] p-3">
                <div className="text-[#78716C]">Số nhân CPU</div>
                <div className="font-bold mt-1 tabular-nums">{diag.cpu_count} cores</div>
              </div>
              <div className="rounded-[8px] border border-[#DED9CE] bg-[#F8F7F2] p-3">
                <div className="text-[#78716C]">Giới hạn biên dịch</div>
                <div className="font-bold mt-1 tabular-nums">{diag.compile_timeout_sec}s / {diag.compile_memory_mb}MB</div>
              </div>
              <div className="rounded-[8px] border border-[#DED9CE] bg-[#F8F7F2] p-3">
                <div className="text-[#78716C]">Giới hạn Output (OLE)</div>
                <div className="font-bold mt-1 tabular-nums">{diag.max_output_mb} MB</div>
              </div>
            </div>
          </Card>
        )
      )}

      {/* Create User Drawer */}
      <Drawer open={userDrawer} onClose={() => setUserDrawer(false)} title="Tạo tài khoản người dùng mới">
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            try {
              await apiFetch("/api/auth/users", {
                method: "POST",
                body: JSON.stringify({
                  ...newUser,
                  contestant_sbd: newUser.contestant_sbd || null,
                }),
              });
              notify("success", `Đã tạo tài khoản ${newUser.username}`);
              setUserDrawer(false);
              setNewUser({ username: "", email: "", full_name: "", password: "", role: "teacher", contestant_sbd: "" });
              load();
            } catch (err) {
              notify("error", "Tạo tài khoản thất bại", err instanceof Error ? err.message : "");
            }
          }}
          className="space-y-4"
        >
          <div>
            <label className={labelClass}>Tên đăng nhập *</label>
            <input
              required
              value={newUser.username}
              onChange={(e) => setNewUser({ ...newUser, username: e.target.value })}
              className={inputClass}
            />
          </div>
          <div>
            <label className={labelClass}>Email *</label>
            <input
              type="email"
              required
              value={newUser.email}
              onChange={(e) => setNewUser({ ...newUser, email: e.target.value })}
              className={inputClass}
            />
          </div>
          <div>
            <label className={labelClass}>Họ và tên *</label>
            <input
              required
              value={newUser.full_name}
              onChange={(e) => setNewUser({ ...newUser, full_name: e.target.value })}
              className={inputClass}
            />
          </div>
          <div>
            <label className={labelClass}>Mật khẩu *</label>
            <input
              type="password"
              required
              minLength={6}
              value={newUser.password}
              onChange={(e) => setNewUser({ ...newUser, password: e.target.value })}
              className={inputClass}
            />
          </div>
          <div>
            <label className={labelClass}>Vai trò phân quyền *</label>
            <select
              value={newUser.role}
              onChange={(e) => setNewUser({ ...newUser, role: e.target.value })}
              className={inputClass}
            >
              <option value="teacher">Giáo viên / Giám khảo</option>
              <option value="contest_admin">Quản trị viên kỳ thi</option>
              <option value="super_admin">Super Admin</option>
              <option value="contestant">Thí sinh</option>
            </select>
          </div>
          {newUser.role === "contestant" && (
            <div>
              <label className={labelClass}>Liên kết Số báo danh (SBD)</label>
              <input
                value={newUser.contestant_sbd}
                onChange={(e) => setNewUser({ ...newUser, contestant_sbd: e.target.value })}
                className={`${inputClass} font-mono`}
                placeholder="VD: SBD001"
              />
            </div>
          )}
          <div className="flex justify-end gap-2 pt-3 border-t border-[#DED9CE]">
            <Button type="button" variant="secondary" onClick={() => setUserDrawer(false)}>Hủy</Button>
            <Button type="submit">Tạo tài khoản</Button>
          </div>
        </form>
      </Drawer>
    </div>
  );
}
