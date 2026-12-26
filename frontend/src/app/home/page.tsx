"use client";

import React, { useCallback, useEffect, useState } from "react";
import {
  Award,
  CheckCircle2,
  Megaphone,
  Pin,
  PinOff,
  Plus,
  Trash2,
  Trophy,
  Users,
  X,
} from "lucide-react";
import { apiFetch, formatDateTime } from "@/lib/api";
import { ROLE_LABELS } from "@/lib/verdicts";
import { useAuth } from "@/contexts/AuthContext";
import { useContest } from "@/contexts/ContestContext";
import { useToast } from "@/contexts/ToastContext";
import {
  Button,
  Card,
  EmptyState,
  LoadingState,
  PageHeader,
  inputClass,
} from "@/components/ui/Primitives";
import { MathMarkdown } from "@/components/ui/MathMarkdown";

interface AnnouncementItem {
  id: string;
  title: string;
  content: string;
  is_pinned: boolean;
  author_name: string;
  author_role: string;
  created_at: string;
  updated_at: string;
}

interface StudentProgressRow {
  contestant_id: string;
  sbd: string;
  full_name: string;
  class_name: string;
  school: string;
  attempted_problems: number;
  solved_problems: number;
  total_problems: number;
  problem_score: number;
  bonus_points: number;
  total_score: number;
  max_total_score: number;
}

interface ProgressResponse {
  contest: { id: string; code: string; name: string } | null;
  my_progress: StudentProgressRow | null;
  students: StudentProgressRow[];
}

export default function HomePage() {
  const { user, hasRole } = useAuth();
  const { activeContest } = useContest();
  const { notify } = useToast();

  const canManage = hasRole("teacher");

  const [announcements, setAnnouncements] = useState<AnnouncementItem[]>([]);
  const [progress, setProgress] = useState<ProgressResponse | null>(null);
  const [loading, setLoading] = useState(true);

  // Create announcement form
  const [showCreate, setShowCreate] = useState(false);
  const [title, setTitle] = useState("");
  const [content, setContent] = useState("");
  const [isPinned, setIsPinned] = useState(false);
  const [saving, setSaving] = useState(false);

  const loadData = useCallback(async () => {
    try {
      const qs = activeContest ? `?contest_id=${encodeURIComponent(activeContest.id)}` : "";
      const [annList, prog] = await Promise.all([
        apiFetch<AnnouncementItem[]>("/api/announcements"),
        apiFetch<ProgressResponse>(`/api/announcements/student-progress${qs}`),
      ]);
      setAnnouncements(annList);
      setProgress(prog);
    } catch (err) {
      notify("error", "Không thể tải trang chủ", err instanceof Error ? err.message : "");
    } finally {
      setLoading(false);
    }
  }, [activeContest, notify]);

  useEffect(() => {
    setLoading(true);
    loadData();
  }, [loadData]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) {
      notify("warning", "Vui lòng nhập tiêu đề thông báo.");
      return;
    }
    setSaving(true);
    try {
      await apiFetch("/api/announcements", {
        method: "POST",
        body: JSON.stringify({
          title: title.trim(),
          content: content.trim(),
          is_pinned: isPinned,
        }),
      });
      notify("success", "Đã đăng thông báo mới!");
      setTitle("");
      setContent("");
      setIsPinned(false);
      setShowCreate(false);
      await loadData();
    } catch (err) {
      notify("error", "Không thể đăng thông báo", err instanceof Error ? err.message : "");
    } finally {
      setSaving(false);
    }
  };

  const handleTogglePin = async (ann: AnnouncementItem) => {
    try {
      await apiFetch(`/api/announcements/${ann.id}`, {
        method: "PATCH",
        body: JSON.stringify({ is_pinned: !ann.is_pinned }),
      });
      notify("success", ann.is_pinned ? "Đã bỏ ghim thông báo" : "Đã ghim thông báo lên đầu");
      await loadData();
    } catch (err) {
      notify("error", "Thao tác thất bại", err instanceof Error ? err.message : "");
    }
  };

  const handleDelete = async (ann: AnnouncementItem) => {
    if (!confirm(`Xóa thông báo "${ann.title}"?`)) return;
    try {
      await apiFetch(`/api/announcements/${ann.id}`, { method: "DELETE" });
      notify("success", "Đã xóa thông báo");
      await loadData();
    } catch (err) {
      notify("error", "Xóa thất bại", err instanceof Error ? err.message : "");
    }
  };

  if (loading) {
    return <LoadingState message="Đang tải Trang chủ..." />;
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Trang chủ"
        subtitle="Thông báo từ Ban tổ chức / Giáo viên và tiến độ làm bài của học sinh."
        actions={
          canManage && (
            <Button variant="primary" onClick={() => setShowCreate((v) => !v)}>
              {showCreate ? <X className="h-4 w-4" /> : <Plus className="h-4 w-4" />}
              {showCreate ? "Đóng biểu mẫu" : "Đăng thông báo"}
            </Button>
          )
        }
      />

      {/* Create Announcement Form (Teacher / Admin) */}
      {canManage && showCreate && (
        <Card className="p-5 border-[#9B3F26]/40">
          <form onSubmit={handleCreate} className="space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-[16px] font-bold text-[#9B3F26] flex items-center gap-2">
                <Megaphone className="h-4.5 w-4.5" /> Đăng thông báo mới
              </h3>
            </div>
            <div>
              <label className="block text-[13.5px] font-semibold text-[#292524] mb-1">
                Tiêu đề thông báo *
              </label>
              <input
                type="text"
                className={inputClass}
                placeholder="VD: Lịch thi học sinh giỏi Tin học cấp trường..."
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                required
              />
            </div>
            <div>
              <label className="block text-[13.5px] font-semibold text-[#292524] mb-1">
                Nội dung (Hỗ trợ Markdown)
              </label>
              <textarea
                rows={4}
                className={inputClass}
                placeholder="Nhập nội dung thông báo cho thí sinh và giáo viên..."
                value={content}
                onChange={(e) => setContent(e.target.value)}
              />
            </div>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <label className="inline-flex items-center gap-2 text-[14px] font-medium text-[#292524] cursor-pointer">
                <input
                  type="checkbox"
                  checked={isPinned}
                  onChange={(e) => setIsPinned(e.target.checked)}
                  className="h-4 w-4 accent-[#9B3F26]"
                />
                <Pin className="h-4 w-4 text-[#9B3F26]" />
                Ghim thông báo này lên đầu trang
              </label>
              <div className="flex items-center gap-2">
                <Button type="button" variant="secondary" onClick={() => setShowCreate(false)}>
                  Hủy
                </Button>
                <Button type="submit" variant="primary" disabled={saving}>
                  {saving ? "Đang đăng..." : "Đăng thông báo"}
                </Button>
              </div>
            </div>
          </form>
        </Card>
      )}

      {/* Personal Student Progress Card (Contestant) */}
      {user?.role === "contestant" && (
        <Card className="p-5">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
            <h2 className="text-[17px] font-bold text-[#292524] flex items-center gap-2">
              <Award className="h-5 w-5 text-[#9B3F26]" />
              Tiến độ làm bài của bạn
              {progress?.contest && (
                <span className="text-[13.5px] font-normal text-[#78716C]">
                  — [{progress.contest.code}] {progress.contest.name}
                </span>
              )}
            </h2>
          </div>

          {progress?.my_progress ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              <div className="rounded-[10px] border border-[#DED9CE] bg-[#F8F7F2] p-4">
                <div className="text-[13px] font-medium text-[#78716C]">Số bài đã làm</div>
                <div className="mt-1 text-[24px] font-bold text-[#292524] tabular-nums">
                  {progress.my_progress.attempted_problems} / {progress.my_progress.total_problems}
                </div>
                <div className="text-[12.5px] text-[#78716C] mt-0.5">
                  Đạt tối đa (AC):{" "}
                  <strong className="text-[#16A34A]">{progress.my_progress.solved_problems}</strong> bài
                </div>
              </div>

              <div className="rounded-[10px] border border-[#DED9CE] bg-[#F8F7F2] p-4">
                <div className="text-[13px] font-medium text-[#78716C]">Điểm bài thi</div>
                <div className="mt-1 text-[24px] font-bold text-[#9B3F26] tabular-nums">
                  {progress.my_progress.problem_score.toFixed(2)}
                </div>
                <div className="text-[12.5px] text-[#78716C] mt-0.5">
                  Tối đa: {progress.my_progress.max_total_score} điểm
                </div>
              </div>

              <div className="rounded-[10px] border border-[#DED9CE] bg-[#F8F7F2] p-4">
                <div className="text-[13px] font-medium text-[#78716C]">Điểm thưởng</div>
                <div className="mt-1 text-[24px] font-bold text-[#D97706] tabular-nums">
                  +{progress.my_progress.bonus_points.toFixed(2)}
                </div>
                <div className="text-[12.5px] text-[#78716C] mt-0.5">Cộng trực tiếp vào tổng điểm</div>
              </div>

              <div className="rounded-[10px] border border-[#9B3F26]/40 bg-[#F3E5DD]/50 p-4">
                <div className="text-[13px] font-semibold text-[#9B3F26]">Tổng điểm hiện tại</div>
                <div className="mt-1 text-[24px] font-bold text-[#9B3F26] tabular-nums">
                  {progress.my_progress.total_score.toFixed(2)}
                </div>
                <div className="text-[12.5px] text-[#78716C] mt-0.5">
                  SBD: <strong className="font-mono text-[#292524]">{progress.my_progress.sbd}</strong>
                </div>
              </div>
            </div>
          ) : (
            <div className="text-[14.5px] text-[#78716C]">
              Tài khoản của bạn chưa được gắn với thí sinh trong kỳ thi đang chọn.
            </div>
          )}
        </Card>
      )}

      {/* Announcements Board */}
      <div className="space-y-3">
        <h2 className="text-[18px] font-bold text-[#292524] flex items-center gap-2">
          <Megaphone className="h-5 w-5 text-[#9B3F26]" />
          Bảng thông báo ({announcements.length})
        </h2>

        {announcements.length === 0 ? (
          <EmptyState
            icon={<Megaphone className="h-6 w-6" />}
            title="Chưa có thông báo nào"
            description={
              canManage
                ? "Bấm 'Đăng thông báo' ở góc trên để gửi thông báo đến học sinh và giáo viên."
                : "Ban tổ chức chưa đăng thông báo nào."
            }
          />
        ) : (
          <div className="space-y-3">
            {announcements.map((ann) => (
              <Card
                key={ann.id}
                className={`p-5 ${
                  ann.is_pinned ? "border-[#9B3F26] bg-[#F3E5DD]/25" : "border-[#DED9CE]"
                }`}
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="space-y-1 min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      {ann.is_pinned && (
                        <span className="inline-flex items-center gap-1 rounded-[6px] bg-[#9B3F26] text-white px-2 py-0.5 text-[12px] font-semibold">
                          <Pin className="h-3 w-3" /> Đã ghim
                        </span>
                      )}
                      <h3 className="text-[17px] font-bold text-[#292524]">{ann.title}</h3>
                    </div>
                    <div className="text-[12.5px] text-[#78716C]">
                      Đăng bởi <strong className="text-[#292524]">{ann.author_name}</strong> (
                      {ROLE_LABELS[ann.author_role] || ann.author_role}) ·{" "}
                      {formatDateTime(ann.created_at)}
                    </div>
                  </div>

                  {canManage && (
                    <div className="flex items-center gap-1.5 shrink-0">
                      <Button
                        variant={ann.is_pinned ? "soft" : "secondary"}
                        size="sm"
                        onClick={() => handleTogglePin(ann)}
                        title={ann.is_pinned ? "Bỏ ghim" : "Ghim lên đầu"}
                      >
                        {ann.is_pinned ? (
                          <>
                            <PinOff className="h-3.5 w-3.5" /> Bỏ ghim
                          </>
                        ) : (
                          <>
                            <Pin className="h-3.5 w-3.5" /> Ghim
                          </>
                        )}
                      </Button>
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => handleDelete(ann)}
                        className="text-[#DC2626] hover:bg-[#FEF2F2]"
                        title="Xóa thông báo"
                      >
                        <Trash2 className="h-4 w-4" />
                      </Button>
                    </div>
                  )}
                </div>

                {ann.content && (
                  <div className="mt-3 pt-3 border-t border-[#DED9CE]/70 text-[15px] text-[#292524]">
                    <MathMarkdown content={ann.content} />
                  </div>
                )}
              </Card>
            ))}
          </div>
        )}
      </div>

      {/* Teacher/Admin View: Student Progress Summary Table */}
      {canManage && (
        <Card className="overflow-hidden">
          <div className="px-5 py-4 border-b border-[#DED9CE] flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-[17px] font-bold text-[#292524] flex items-center gap-2">
                <Users className="h-5 w-5 text-[#9B3F26]" />
                Tiến độ & Điểm số học sinh
              </h2>
              {progress?.contest && (
                <p className="text-[13.5px] text-[#78716C] mt-0.5">
                  Kỳ thi: [{progress.contest.code}] {progress.contest.name} ·{" "}
                  {progress.students.length} học sinh
                </p>
              )}
            </div>
          </div>

          {!progress || progress.students.length === 0 ? (
            <div className="p-6 text-center text-[14.5px] text-[#78716C]">
              Chưa có dữ liệu thí sinh trong kỳ thi đang chọn.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-[14.5px] border-collapse">
                <thead className="bg-[#F8F7F2] border-b border-[#DED9CE] text-left text-[#78716C]">
                  <tr>
                    <th className="py-2.5 px-4 font-semibold">#</th>
                    <th className="py-2.5 px-3 font-semibold">SBD</th>
                    <th className="py-2.5 px-3 font-semibold">Họ và tên</th>
                    <th className="py-2.5 px-3 font-semibold">Lớp / Trường</th>
                    <th className="py-2.5 px-3 font-semibold text-center">Đã làm</th>
                    <th className="py-2.5 px-3 font-semibold text-center">Đạt AC</th>
                    <th className="py-2.5 px-3 font-semibold text-right">Điểm bài thi</th>
                    <th className="py-2.5 px-3 font-semibold text-right">Điểm thưởng</th>
                    <th className="py-2.5 px-4 font-semibold text-right">Tổng điểm</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#DED9CE]">
                  {progress.students.map((st, idx) => (
                    <tr key={st.contestant_id} className="hover:bg-[#F8F7F2]/60">
                      <td className="py-2.5 px-4 font-semibold text-[#78716C] tabular-nums">
                        {idx === 0 ? (
                          <span className="inline-flex items-center gap-1 text-[#D97706]">
                            <Trophy className="h-4 w-4" /> 1
                          </span>
                        ) : (
                          idx + 1
                        )}
                      </td>
                      <td className="py-2.5 px-3 font-mono font-semibold text-[#292524]">
                        {st.sbd}
                      </td>
                      <td className="py-2.5 px-3 font-semibold text-[#292524]">{st.full_name}</td>
                      <td className="py-2.5 px-3 text-[#78716C]">
                        {[st.class_name, st.school].filter(Boolean).join(" · ") || "—"}
                      </td>
                      <td className="py-2.5 px-3 text-center tabular-nums">
                        {st.attempted_problems}/{st.total_problems}
                      </td>
                      <td className="py-2.5 px-3 text-center tabular-nums">
                        <span className="inline-flex items-center gap-1 font-semibold text-[#16A34A]">
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          {st.solved_problems}/{st.total_problems}
                        </span>
                      </td>
                      <td className="py-2.5 px-3 text-right tabular-nums">
                        {st.problem_score.toFixed(2)}
                      </td>
                      <td className="py-2.5 px-3 text-right tabular-nums text-[#D97706] font-medium">
                        {st.bonus_points > 0 ? `+${st.bonus_points.toFixed(2)}` : "0"}
                      </td>
                      <td className="py-2.5 px-4 text-right font-bold text-[#9B3F26] tabular-nums">
                        {st.total_score.toFixed(2)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      )}
    </div>
  );
}
