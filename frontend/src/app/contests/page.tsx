"use client";

import React, { useRef, useState } from "react";
import {
  Plus,
  Copy,
  Archive,
  RotateCcw,
  Lock,
  Unlock,
  Download,
  Upload,
  Trash2,
  Edit3,
  CheckCircle2,
  Trophy,
  Search,
} from "lucide-react";
import { apiDownload, apiFetch, formatDateTime } from "@/lib/api";
import type { Contest } from "@/lib/types";
import { useContest } from "@/contexts/ContestContext";
import { useAuth } from "@/contexts/AuthContext";
import { useToast } from "@/contexts/ToastContext";
import {
  Button,
  Card,
  Drawer,
  EmptyState,
  PageHeader,
  inputClass,
  labelClass,
} from "@/components/ui/Primitives";

const ALL_LANGS = [
  { code: "cpp", label: "C++" },
  { code: "c", label: "C" },
  { code: "python3", label: "Python 3" },
  { code: "pascal", label: "Pascal" },
  { code: "java", label: "Java" },
];

export default function ContestsPage() {
  const { contests, activeContest, setActiveContestId, refreshContests } = useContest();
  const { hasRole } = useAuth();
  const { notify } = useToast();

  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [editing, setEditing] = useState<Contest | null>(null);
  const [saving, setSaving] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [importTargetId, setImportTargetId] = useState<string | null>(null);
  const [importReport, setImportReport] = useState<Record<string, unknown> | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const [form, setForm] = useState({
    code: "",
    name: "",
    description: "",
    start_time: "",
    end_time: "",
    total_score: 20,
    mode: "offline" as "offline" | "online" | "hybrid",
    scoring_policy: "last_submission" as "last_submission" | "best_submission",
    tie_break_rule: "score_then_ac_tests" as "score_then_ac_tests" | "score_then_time" | "score_then_sbd",
    allowed_languages: ["c", "cpp", "python3", "pascal", "java"],
    show_scoreboard: false,
    show_hidden_tests: false,
  });

  const openCreate = () => {
    setEditing(null);
    setForm({
      code: "",
      name: "",
      description: "",
      start_time: "",
      end_time: "",
      total_score: 20,
      mode: "offline",
      scoring_policy: "last_submission",
      tie_break_rule: "score_then_ac_tests",
      allowed_languages: ["c", "cpp", "python3", "pascal", "java"],
      show_scoreboard: false,
      show_hidden_tests: false,
    });
    setDrawerOpen(true);
  };

  const openEdit = (c: Contest) => {
    setEditing(c);
    setForm({
      code: c.code,
      name: c.name,
      description: c.description,
      start_time: c.start_time ? c.start_time.slice(0, 16) : "",
      end_time: c.end_time ? c.end_time.slice(0, 16) : "",
      total_score: c.total_score,
      mode: c.mode,
      scoring_policy: c.scoring_policy,
      tie_break_rule: c.tie_break_rule,
      allowed_languages: c.allowed_languages || ["cpp", "python3"],
      show_scoreboard: Boolean(c.contestant_visibility?.show_scoreboard),
      show_hidden_tests: Boolean(c.contestant_visibility?.show_hidden_tests),
    });
    setDrawerOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const payload = {
        code: form.code,
        name: form.name,
        description: form.description,
        start_time: form.start_time ? new Date(form.start_time).toISOString() : null,
        end_time: form.end_time ? new Date(form.end_time).toISOString() : null,
        total_score: Number(form.total_score),
        mode: form.mode,
        scoring_policy: form.scoring_policy,
        tie_break_rule: form.tie_break_rule,
        allowed_languages: form.allowed_languages,
        contestant_visibility: {
          show_scoreboard: form.show_scoreboard,
          show_hidden_tests: form.show_hidden_tests,
          show_score: true,
          show_verdict: true,
          show_sample_io: true,
        },
      };
      if (editing) {
        await apiFetch(`/api/contests/${editing.id}`, {
          method: "PATCH",
          body: JSON.stringify(payload),
        });
        notify("success", "Đã cập nhật kỳ thi", form.name);
      } else {
        const created = await apiFetch<Contest>("/api/contests", {
          method: "POST",
          body: JSON.stringify(payload),
        });
        setActiveContestId(created.id);
        notify("success", "Đã tạo kỳ thi mới", created.name);
      }
      await refreshContests();
      setDrawerOpen(false);
    } catch (err) {
      notify("error", "Lưu kỳ thi thất bại", err instanceof Error ? err.message : "");
    } finally {
      setSaving(false);
    }
  };

  const handleAction = async (fn: () => Promise<void>, okTitle: string) => {
    try {
      await fn();
      await refreshContests();
      notify("success", okTitle);
    } catch (err) {
      notify("error", "Thao tác thất bại", err instanceof Error ? err.message : "");
    }
  };

  const handleArchiveUpload = async (file: File) => {
    if (!importTargetId) return;
    const fd = new FormData();
    fd.append("file", file);
    try {
      const res = await apiFetch<Record<string, unknown>>(
        `/api/contests/${importTargetId}/import-archive`,
        { method: "POST", body: fd }
      );
      setImportReport(res);
      notify("success", "Đã nhập gói lưu trữ / .contest thành công");
      await refreshContests();
    } catch (err) {
      notify("error", "Nhập gói thất bại", err instanceof Error ? err.message : "");
    }
  };

  const filtered = contests.filter((c) => {
    const q = search.trim().toLowerCase();
    const matchQ = !q || c.name.toLowerCase().includes(q) || c.code.toLowerCase().includes(q);
    const matchStatus = statusFilter === "all" || c.status === statusFilter;
    return matchQ && matchStatus;
  });

  const isAdmin = hasRole("contest_admin");

  return (
    <div className="space-y-5">
      <PageHeader
        title="Quản lý kỳ thi"
        subtitle="Tạo, cấu hình quy chế, khóa, sao lưu ZIP và nhập gói .contest Themis đã xác minh."
        actions={
          isAdmin && (
            <Button onClick={openCreate}>
              <Plus className="h-4 w-4" /> Tạo kỳ thi mới
            </Button>
          )
        }
      />

      <input
        ref={fileRef}
        type="file"
        accept=".zip,.contest"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) handleArchiveUpload(f);
          e.target.value = "";
        }}
      />

      {importReport && (
        <Card className="p-4 border-[#16A34A]/40 bg-[#ECFDF3]/40">
          <div className="flex items-start justify-between gap-3">
            <div className="text-[14px] space-y-1">
              <div className="font-semibold text-[#16A34A]">
                Kết quả nhập gói .contest / ZIP ({String(importReport.files_extracted || 0)} tệp giải nén an toàn)
              </div>
              {Array.isArray(importReport.notes) &&
                importReport.notes.map((n, i) => (
                  <p key={i} className="text-[#292524]">• {String(n)}</p>
                ))}
            </div>
            <Button variant="ghost" size="sm" onClick={() => setImportReport(null)}>Đóng</Button>
          </div>
        </Card>
      )}

      {/* Search & filter bar */}
      <Card className="p-4 flex flex-wrap items-center gap-3">
        <div className="relative flex-1 min-w-[220px]">
          <Search className="h-4 w-4 text-[#78716C] absolute left-3 top-3" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Tìm theo mã hoặc tên kỳ thi..."
            className={`${inputClass} pl-9`}
          />
        </div>
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="rounded-[8px] border border-[#DED9CE] bg-white px-3 py-2 text-[14.5px]"
        >
          <option value="all">Tất cả trạng thái</option>
          <option value="active">Đang hoạt động</option>
          <option value="draft">Nháp</option>
          <option value="locked">Đã khóa</option>
          <option value="archived">Đã lưu trữ</option>
        </select>
      </Card>

      {filtered.length === 0 ? (
        <EmptyState
          icon={<Trophy className="h-6 w-6" />}
          title="Không tìm thấy kỳ thi nào"
          description="Hãy tạo kỳ thi đầu tiên hoặc thay đổi bộ lọc tìm kiếm."
          action={isAdmin && <Button onClick={openCreate}>Tạo kỳ thi mới</Button>}
        />
      ) : (
        <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
          {filtered.map((c) => {
            const isSelected = activeContest?.id === c.id;
            return (
              <Card
                key={c.id}
                className={`p-5 flex flex-col justify-between gap-4 ${
                  isSelected ? "border-[#9B3F26] ring-1 ring-[#9B3F26]/20" : ""
                }`}
              >
                <div>
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-[13px] font-semibold rounded-[6px] bg-[#F3E5DD] text-[#9B3F26] px-2 py-0.5">
                          {c.code}
                        </span>
                        <span className="text-[12.5px] rounded-[6px] border border-[#DED9CE] bg-[#F8F7F2] px-2 py-0.5 text-[#78716C]">
                          {c.mode === "offline" ? "Chấm Offline" : c.mode === "online" ? "Thi Online" : "Hybrid"}
                        </span>
                        {c.is_locked && (
                          <span className="text-[12.5px] rounded-[6px] bg-[#FEF2F2] text-[#DC2626] px-2 py-0.5 font-medium">
                            Đã khóa
                          </span>
                        )}
                        {c.status === "archived" && (
                          <span className="text-[12.5px] rounded-[6px] bg-[#F5F4EF] text-[#78716C] px-2 py-0.5 font-medium">
                            Lưu trữ
                          </span>
                        )}
                      </div>
                      <h3 className="text-[18px] font-bold text-[#292524] mt-2">{c.name}</h3>
                    </div>
                    <Button
                      variant={isSelected ? "soft" : "secondary"}
                      size="sm"
                      onClick={() => {
                        setActiveContestId(c.id);
                        notify("info", `Đã chuyển kỳ thi làm việc: ${c.code}`);
                      }}
                    >
                      {isSelected ? (
                        <>
                          <CheckCircle2 className="h-4 w-4" /> Đang chọn
                        </>
                      ) : (
                        "Chọn làm việc"
                      )}
                    </Button>
                  </div>

                  {c.description && (
                    <p className="text-[14px] text-[#78716C] mt-2 line-clamp-2">{c.description}</p>
                  )}

                  <div className="mt-3 grid grid-cols-2 sm:grid-cols-3 gap-2 text-[13px] text-[#78716C] bg-[#F8F7F2] rounded-[8px] p-2.5 border border-[#DED9CE]/70">
                    <div>
                      Tổng điểm: <strong className="text-[#292524] tabular-nums">{c.total_score}</strong>
                    </div>
                    <div>
                      Chính sách:{" "}
                      <strong className="text-[#292524]">
                        {c.scoring_policy === "best_submission" ? "Điểm cao nhất" : "Bài cuối cùng"}
                      </strong>
                    </div>
                    <div>
                      Cập nhật: <strong className="text-[#292524]">{formatDateTime(c.updated_at)}</strong>
                    </div>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 pt-3 border-t border-[#DED9CE]">
                  {isAdmin && (
                    <>
                      <Button variant="secondary" size="sm" onClick={() => openEdit(c)}>
                        <Edit3 className="h-3.5 w-3.5" /> Sửa
                      </Button>
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={() =>
                          handleAction(
                            async () => {
                              await apiFetch(`/api/contests/${c.id}/clone`, { method: "POST" });
                            },
                            "Đã sao chép kỳ thi"
                          )
                        }
                      >
                        <Copy className="h-3.5 w-3.5" /> Sao chép
                      </Button>
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={() =>
                          handleAction(
                            async () => {
                              await apiFetch(`/api/contests/${c.id}/lock?locked=${!c.is_locked}`, {
                                method: "POST",
                              });
                            },
                            c.is_locked ? "Đã mở khóa kỳ thi" : "Đã khóa kỳ thi"
                          )
                        }
                      >
                        {c.is_locked ? <Unlock className="h-3.5 w-3.5" /> : <Lock className="h-3.5 w-3.5" />}
                        {c.is_locked ? "Mở khóa" : "Khóa"}
                      </Button>
                      {c.status === "archived" ? (
                        <Button
                          variant="secondary"
                          size="sm"
                          onClick={() =>
                            handleAction(
                              async () => {
                                await apiFetch(`/api/contests/${c.id}/reopen`, { method: "POST" });
                              },
                              "Đã mở lại kỳ thi"
                            )
                          }
                        >
                          <RotateCcw className="h-3.5 w-3.5" /> Mở lại
                        </Button>
                      ) : (
                        <Button
                          variant="secondary"
                          size="sm"
                          onClick={() =>
                            handleAction(
                              async () => {
                                await apiFetch(`/api/contests/${c.id}/archive`, { method: "POST" });
                              },
                              "Đã lưu trữ kỳ thi"
                            )
                          }
                        >
                          <Archive className="h-3.5 w-3.5" /> Lưu trữ
                        </Button>
                      )}
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={() => {
                          setImportTargetId(c.id);
                          fileRef.current?.click();
                        }}
                      >
                        <Upload className="h-3.5 w-3.5" /> Nhập .contest/ZIP
                      </Button>
                    </>
                  )}
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => apiDownload(`/api/contests/${c.id}/export-zip`, `${c.code}_backup.zip`)}
                  >
                    <Download className="h-3.5 w-3.5" /> Xuất ZIP
                  </Button>
                  {isAdmin && (
                    confirmDeleteId === c.id ? (
                      <div className="inline-flex items-center gap-1.5 ml-auto">
                        <Button
                          variant="danger"
                          size="sm"
                          onClick={() =>
                            handleAction(async () => {
                              await apiFetch(`/api/contests/${c.id}`, { method: "DELETE" });
                              setConfirmDeleteId(null);
                            }, "Đã xóa kỳ thi")
                          }
                        >
                          Xác nhận xóa
                        </Button>
                        <Button variant="ghost" size="sm" onClick={() => setConfirmDeleteId(null)}>
                          Hủy
                        </Button>
                      </div>
                    ) : (
                      <Button
                        variant="ghost"
                        size="sm"
                        className="ml-auto text-[#DC2626] hover:bg-[#FEF2F2]"
                        onClick={() => setConfirmDeleteId(c.id)}
                      >
                        <Trash2 className="h-3.5 w-3.5" /> Xóa
                      </Button>
                    )
                  )}
                </div>
              </Card>
            );
          })}
        </div>
      )}

      {/* Create / Edit Contest Drawer */}
      <Drawer
        open={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        title={editing ? `Chỉnh sửa kỳ thi ${editing.code}` : "Tạo kỳ thi mới"}
        subtitle="Thiết lập thông tin chung, thời gian, quy chế chấm và ngôn ngữ được phép."
      >
        <form onSubmit={handleSave} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className={labelClass}>Mã kỳ thi *</label>
              <input
                required
                value={form.code}
                onChange={(e) => setForm({ ...form, code: e.target.value })}
                className={inputClass}
                placeholder="VD: HSG_2026"
              />
            </div>
            <div>
              <label className={labelClass}>Tổng điểm tối đa</label>
              <input
                type="number"
                step="0.5"
                min="1"
                value={form.total_score}
                onChange={(e) => setForm({ ...form, total_score: Number(e.target.value) })}
                className={inputClass}
              />
            </div>
          </div>

          <div>
            <label className={labelClass}>Tên kỳ thi *</label>
            <input
              required
              value={form.name}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
              className={inputClass}
              placeholder="Kỳ thi Chọn Học sinh giỏi Tin học..."
            />
          </div>

          <div>
            <label className={labelClass}>Mô tả / Ghi chú quy chế</label>
            <textarea
              rows={3}
              value={form.description}
              onChange={(e) => setForm({ ...form, description: e.target.value })}
              className={inputClass}
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className={labelClass}>Thời gian bắt đầu</label>
              <input
                type="datetime-local"
                value={form.start_time}
                onChange={(e) => setForm({ ...form, start_time: e.target.value })}
                className={inputClass}
              />
            </div>
            <div>
              <label className={labelClass}>Thời gian kết thúc</label>
              <input
                type="datetime-local"
                value={form.end_time}
                onChange={(e) => setForm({ ...form, end_time: e.target.value })}
                className={inputClass}
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className={labelClass}>Chế độ thi</label>
              <select
                value={form.mode}
                onChange={(e) => setForm({ ...form, mode: e.target.value as "offline" | "online" | "hybrid" })}
                className={inputClass}
              >
                <option value="offline">Chấm Offline (LAN)</option>
                <option value="online">Thi Online (Internet)</option>
                <option value="hybrid">Kết hợp (Hybrid)</option>
              </select>
            </div>
            <div>
              <label className={labelClass}>Chính sách tính điểm</label>
              <select
                value={form.scoring_policy}
                onChange={(e) =>
                  setForm({ ...form, scoring_policy: e.target.value as "last_submission" | "best_submission" })
                }
                className={inputClass}
              >
                <option value="last_submission">Bài nộp cuối cùng</option>
                <option value="best_submission">Điểm cao nhất</option>
              </select>
            </div>
            <div>
              <label className={labelClass}>Quy tắc đồng điểm</label>
              <select
                value={form.tie_break_rule}
                onChange={(e) =>
                  setForm({
                    ...form,
                    tie_break_rule: e.target.value as "score_then_ac_tests" | "score_then_time" | "score_then_sbd",
                  })
                }
                className={inputClass}
              >
                <option value="score_then_ac_tests">Điểm → Số test đạt</option>
                <option value="score_then_time">Điểm → Tổng thời gian</option>
                <option value="score_then_sbd">Điểm → Số báo danh</option>
              </select>
            </div>
          </div>

          <div>
            <label className={labelClass}>Ngôn ngữ lập trình được phép</label>
            <div className="flex flex-wrap gap-2">
              {ALL_LANGS.map((l) => {
                const checked = form.allowed_languages.includes(l.code);
                return (
                  <label
                    key={l.code}
                    className={`inline-flex items-center gap-2 rounded-[8px] border px-3 py-1.5 text-[14px] cursor-pointer ${
                      checked
                        ? "border-[#9B3F26] bg-[#F3E5DD] text-[#9B3F26] font-medium"
                        : "border-[#DED9CE] bg-white text-[#292524]"
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => {
                        setForm({
                          ...form,
                          allowed_languages: checked
                            ? form.allowed_languages.filter((x) => x !== l.code)
                            : [...form.allowed_languages, l.code],
                        });
                      }}
                      className="accent-[#9B3F26]"
                    />
                    {l.label}
                  </label>
                );
              })}
            </div>
          </div>

          <div className="space-y-2 rounded-[8px] border border-[#DED9CE] bg-[#F8F7F2] p-3.5">
            <div className="text-[14px] font-semibold text-[#292524]">Chính sách hiển thị cho thí sinh</div>
            <label className="flex items-center gap-2 text-[14px] cursor-pointer">
              <input
                type="checkbox"
                checked={form.show_scoreboard}
                onChange={(e) => setForm({ ...form, show_scoreboard: e.target.checked })}
                className="accent-[#9B3F26]"
              />
              Cho phép thí sinh xem bảng điểm ngay cả khi chưa công bố chính thức
            </label>
            <label className="flex items-center gap-2 text-[14px] cursor-pointer">
              <input
                type="checkbox"
                checked={form.show_hidden_tests}
                onChange={(e) => setForm({ ...form, show_hidden_tests: e.target.checked })}
                className="accent-[#9B3F26]"
              />
              Cho phép thí sinh xem Input/Output của test ẩn (mặc định: TẮT để bảo mật đề)
            </label>
          </div>

          <div className="flex items-center justify-end gap-2 pt-4 border-t border-[#DED9CE]">
            <Button type="button" variant="secondary" onClick={() => setDrawerOpen(false)}>
              Hủy
            </Button>
            <Button type="submit" loading={saving}>
              {editing ? "Lưu thay đổi" : "Tạo kỳ thi"}
            </Button>
          </div>
        </form>
      </Drawer>
    </div>
  );
}
