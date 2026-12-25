"use client";

import React, { useCallback, useEffect, useState } from "react";
import {
  Table2,
  Search,
  Download,
  Printer,
  Lock,
  Unlock,
  Globe,
  RefreshCw,
  AlertTriangle,
} from "lucide-react";
import { apiDownload, apiFetch } from "@/lib/api";
import { useContest } from "@/contexts/ContestContext";
import { useAuth } from "@/contexts/AuthContext";
import { useToast } from "@/contexts/ToastContext";
import {
  Button,
  Card,
  EmptyState,
  ErrorState,
  LoadingState,
  PageHeader,
  VerdictBadge,
  inputClass,
} from "@/components/ui/Primitives";
import { SubmissionDetailDrawer } from "@/components/features/SubmissionDetailDrawer";

interface ScoreboardCell {
  problem_id: string;
  problem_code: string;
  submission_id: string | null;
  verdict: string;
  score: number;
  max_score: number;
  passed_tests: number;
  total_tests: number;
  is_stale: boolean;
}

interface ScoreboardRow {
  rank: number;
  contestant_id: string;
  sbd: string;
  full_name: string;
  class_name: string;
  school: string;
  organization: string;
  total_score: number;
  max_total_score: number;
  passed_tests: number;
  total_tests: number;
  grading_status: string;
  has_stale: boolean;
  problems: Record<string, ScoreboardCell>;
}

interface ScoreboardData {
  contest_id: string;
  contest_name: string;
  is_locked: boolean;
  is_published: boolean;
  scoring_policy: string;
  tie_break_rule: string;
  stale_submissions_count: number;
  problems: Array<{ id: string; code: string; title: string; max_score: number }>;
  filters: { schools: string[]; classes: string[]; organizations: string[] };
  rows: ScoreboardRow[];
  total_contestants: number;
}

export default function ScoreboardPage() {
  const { activeContest, refreshContests } = useContest();
  const { hasRole } = useAuth();
  const { notify } = useToast();
  const isTeacher = hasRole("teacher");
  const isAdmin = hasRole("contest_admin");

  const [data, setData] = useState<ScoreboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [search, setSearch] = useState("");
  const [school, setSchool] = useState("");
  const [className, setClassName] = useState("");
  const [org, setOrg] = useState("");
  const [detailSubId, setDetailSubId] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!activeContest) {
      setData(null);
      setLoading(false);
      return;
    }
    setLoading(true);
    setError("");
    try {
      const qs = new URLSearchParams();
      if (search.trim()) qs.set("search", search.trim());
      if (school) qs.set("school", school);
      if (className) qs.set("class_name", className);
      if (org) qs.set("organization", org);
      const res = await apiFetch<ScoreboardData>(
        `/api/contests/${activeContest.id}/scoreboard?${qs.toString()}`
      );
      setData(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Không thể tải bảng điểm.");
    } finally {
      setLoading(false);
    }
  }, [activeContest, search, school, className, org]);

  useEffect(() => {
    load();
  }, [load]);

  if (!activeContest) {
    return (
      <EmptyState
        icon={<Table2 className="h-6 w-6" />}
        title="Chưa chọn kỳ thi"
        description="Vui lòng chọn kỳ thi để xem bảng điểm."
      />
    );
  }

  return (
    <div className="space-y-5">
      <PageHeader
        title="Bảng điểm & Xếp hạng"
        subtitle={`Kỳ thi: ${activeContest.name} · Bấm vào ô điểm từng bài để xem chi tiết test, mã nguồn và chấm lại.`}
        actions={
          <>
            <Button variant="secondary" size="sm" onClick={load}>
              <RefreshCw className="h-4 w-4" /> Làm mới
            </Button>
            {isTeacher && (
              <>
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() =>
                    apiDownload(
                      `/api/contests/${activeContest.id}/scoreboard/export/excel`,
                      `BangDiem_${activeContest.code}.xlsx`
                    )
                  }
                >
                  <Download className="h-4 w-4" /> Excel
                </Button>
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() =>
                    apiDownload(
                      `/api/contests/${activeContest.id}/scoreboard/export/csv`,
                      `BangDiem_${activeContest.code}.csv`
                    )
                  }
                >
                  CSV
                </Button>
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() =>
                    apiDownload(
                      `/api/contests/${activeContest.id}/scoreboard/export/pdf`,
                      `BangDiem_${activeContest.code}.pdf`
                    )
                  }
                >
                  PDF
                </Button>
                <Button variant="secondary" size="sm" onClick={() => window.print()}>
                  <Printer className="h-4 w-4" /> In
                </Button>
              </>
            )}
            {isAdmin && data && (
              <>
                <Button
                  variant={data.is_locked ? "soft" : "secondary"}
                  size="sm"
                  onClick={async () => {
                    await apiFetch(`/api/contests/${activeContest.id}/lock?locked=${!data.is_locked}`, {
                      method: "POST",
                    });
                    notify("success", data.is_locked ? "Đã mở khóa kết quả" : "Đã khóa kết quả chính thức");
                    await refreshContests();
                    load();
                  }}
                >
                  {data.is_locked ? <Unlock className="h-4 w-4" /> : <Lock className="h-4 w-4" />}
                  {data.is_locked ? "Mở khóa" : "Khóa kết quả"}
                </Button>
                <Button
                  size="sm"
                  onClick={async () => {
                    await apiFetch(
                      `/api/contests/${activeContest.id}/scoreboard/publish?published=${!data.is_published}`,
                      { method: "POST" }
                    );
                    notify("success", data.is_published ? "Đã ẩn bảng điểm" : "Đã công bố bảng điểm");
                    await refreshContests();
                    load();
                  }}
                >
                  <Globe className="h-4 w-4" />
                  {data.is_published ? "Đang công bố" : "Công bố bảng điểm"}
                </Button>
              </>
            )}
          </>
        }
      />

      {data && data.stale_submissions_count > 0 && isTeacher && (
        <div className="rounded-[10px] border border-[#FDE68A] bg-[#FFFBEB] px-4 py-3 flex items-center gap-2.5 text-[14px] text-[#92400e] no-print">
          <AlertTriangle className="h-4.5 w-4.5 text-[#D97706] shrink-0" />
          Có {data.stale_submissions_count} ô điểm dựa trên bộ test/cấu hình cũ. Khuyến nghị chấm lại để đảm bảo tính đồng nhất.
        </div>
      )}

      {/* Search & Filters */}
      <Card className="p-4 flex flex-wrap items-center gap-3 no-print">
        <div className="relative flex-1 min-w-[200px]">
          <Search className="h-4 w-4 text-[#78716C] absolute left-3 top-3" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Tìm theo họ tên hoặc số báo danh..."
            className={`${inputClass} pl-9`}
          />
        </div>
        <select
          value={school}
          onChange={(e) => setSchool(e.target.value)}
          className="rounded-[8px] border border-[#DED9CE] bg-white px-3 py-2 text-[14px]"
        >
          <option value="">Tất cả trường</option>
          {(data?.filters.schools || []).map((s) => (
            <option key={s} value={s}>{s}</option>
          ))}
        </select>
        <select
          value={className}
          onChange={(e) => setClassName(e.target.value)}
          className="rounded-[8px] border border-[#DED9CE] bg-white px-3 py-2 text-[14px]"
        >
          <option value="">Tất cả lớp</option>
          {(data?.filters.classes || []).map((c) => (
            <option key={c} value={c}>{c}</option>
          ))}
        </select>
        <select
          value={org}
          onChange={(e) => setOrg(e.target.value)}
          className="rounded-[8px] border border-[#DED9CE] bg-white px-3 py-2 text-[14px]"
        >
          <option value="">Tất cả đơn vị</option>
          {(data?.filters.organizations || []).map((o) => (
            <option key={o} value={o}>{o}</option>
          ))}
        </select>
      </Card>

      {loading ? (
        <LoadingState />
      ) : error ? (
        <ErrorState message={error} onRetry={load} />
      ) : !data || data.rows.length === 0 ? (
        <EmptyState
          icon={<Table2 className="h-6 w-6" />}
          title="Chưa có dữ liệu bảng điểm"
          description="Thêm thí sinh và nhập bài làm để bắt đầu chấm và xếp hạng."
        />
      ) : (
        <Card className="overflow-hidden">
          <div className="overflow-x-auto max-h-[620px]">
            <table className="w-full text-[14.5px] border-collapse">
              <thead className="sticky top-0 z-20 bg-[#F8F7F2] border-b border-[#DED9CE]">
                <tr className="text-left text-[#78716C]">
                  <th className="py-3 px-3 font-semibold text-center w-16 sticky left-0 z-30 bg-[#F8F7F2]">
                    Hạng
                  </th>
                  <th className="py-3 px-3 font-semibold sticky left-16 z-30 bg-[#F8F7F2] min-w-[110px]">
                    SBD
                  </th>
                  <th className="py-3 px-3 font-semibold sticky left-[174px] z-30 bg-[#F8F7F2] border-r border-[#DED9CE] min-w-[190px]">
                    Họ và tên
                  </th>
                  <th className="py-3 px-3 font-semibold min-w-[160px]">Trường / Lớp</th>
                  {data.problems.map((p) => (
                    <th key={p.id} className="py-3 px-3 font-semibold text-center min-w-[115px]">
                      <div className="font-mono text-[#292524]">{p.code}</div>
                      <div className="text-[11.5px] font-normal text-[#78716C]">/{p.max_score}đ</div>
                    </th>
                  ))}
                  <th className="py-3 px-3 font-semibold text-right min-w-[100px]">Tổng điểm</th>
                  <th className="py-3 px-3 font-semibold text-center min-w-[95px]">Test đạt</th>
                  <th className="py-3 px-3 font-semibold text-center">Trạng thái</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#DED9CE]">
                {data.rows.map((r) => (
                  <tr key={r.contestant_id} className="hover:bg-[#F8F7F2]/60 group">
                    <td className="py-2.5 px-3 text-center font-bold tabular-nums sticky left-0 z-10 bg-white group-hover:bg-[#F8F7F2]">
                      <span
                        className={`inline-flex h-7 w-7 items-center justify-center rounded-full text-[13px] ${
                          r.rank === 1
                            ? "bg-[#9B3F26] text-white"
                            : r.rank <= 3
                            ? "bg-[#F3E5DD] text-[#9B3F26]"
                            : "text-[#78716C]"
                        }`}
                      >
                        {r.rank}
                      </span>
                    </td>
                    <td className="py-2.5 px-3 font-mono font-semibold text-[#9B3F26] sticky left-16 z-10 bg-white group-hover:bg-[#F8F7F2]">
                      {r.sbd}
                    </td>
                    <td className="py-2.5 px-3 font-medium text-[#292524] sticky left-[174px] z-10 bg-white group-hover:bg-[#F8F7F2] border-r border-[#DED9CE]">
                      {r.full_name}
                    </td>
                    <td className="py-2.5 px-3 text-[13.5px] text-[#78716C]">
                      <div className="truncate max-w-[200px]" title={r.school}>{r.school || "—"}</div>
                      {r.class_name && <div className="text-[12px]">{r.class_name}</div>}
                    </td>
                    {data.problems.map((p) => {
                      const cell = r.problems[p.id];
                      if (!cell || !cell.submission_id) {
                        return (
                          <td key={p.id} className="py-2.5 px-2 text-center text-[#78716C] text-[13px]">
                            —
                          </td>
                        );
                      }
                      const isFull = cell.verdict === "AC";
                      const isPartial = cell.verdict === "PC" || cell.score > 0;
                      return (
                        <td key={p.id} className="py-2 px-2 text-center">
                          <button
                            onClick={() => setDetailSubId(cell.submission_id)}
                            className={`w-full rounded-[8px] border px-2 py-1.5 text-center transition-colors cursor-pointer ${
                              isFull
                                ? "bg-[#ECFDF3] border-[#BBF7D0] text-[#16A34A] hover:bg-[#dcfce7]"
                                : isPartial
                                ? "bg-[#FFFBEB] border-[#FDE68A] text-[#D97706] hover:bg-[#fef3c7]"
                                : cell.verdict === "Pending" || cell.verdict === "Judging"
                                ? "bg-[#EFF6FF] border-[#BFDBFE] text-[#2563EB]"
                                : "bg-[#FEF2F2] border-[#FECACA] text-[#DC2626] hover:bg-[#fee2e2]"
                            }`}
                          >
                            <div className="font-bold tabular-nums text-[14.5px]">
                              {cell.score.toFixed(2)}
                            </div>
                            <div className="text-[11px] font-medium opacity-85">
                              {cell.verdict} · {cell.passed_tests}/{cell.total_tests}
                            </div>
                          </button>
                        </td>
                      );
                    })}
                    <td className="py-2.5 px-3 text-right font-bold text-[16px] text-[#9B3F26] tabular-nums">
                      {r.total_score.toFixed(2)}
                    </td>
                    <td className="py-2.5 px-3 text-center tabular-nums text-[#292524]">
                      {r.passed_tests}/{r.total_tests}
                    </td>
                    <td className="py-2.5 px-3 text-center">
                      <VerdictBadge
                        verdict={r.grading_status === "Done" ? "AC" : r.grading_status}
                        compact
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      <SubmissionDetailDrawer
        submissionId={detailSubId}
        onClose={() => setDetailSubId(null)}
        onRejudged={load}
      />
    </div>
  );
}
