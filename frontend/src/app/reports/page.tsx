"use client";

import React, { useCallback, useEffect, useState } from "react";
import { BarChart3, Download, Printer, Award, TrendingUp, Users, School } from "lucide-react";
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  ResponsiveContainer,
  CartesianGrid,
} from "recharts";
import { apiDownload, apiFetch } from "@/lib/api";
import { useContest } from "@/contexts/ContestContext";
import { useToast } from "@/contexts/ToastContext";
import {
  Button,
  Card,
  EmptyState,
  LoadingState,
  PageHeader,
} from "@/components/ui/Primitives";

interface ReportData {
  contest_id: string;
  contest_name: string;
  summary: {
    total_contestants: number;
    total_problems: number;
    total_submissions: number;
    avg_score: number;
    median_score: number;
    max_score: number;
    min_score: number;
    max_possible_score: number;
  };
  score_distribution: Array<{ range: string; count: number }>;
  problem_stats: Array<{
    problem_id: string;
    code: string;
    title: string;
    max_score: number;
    submitted_count: number;
    ac_count: number;
    pc_count: number;
    ac_rate: number;
    avg_score: number;
    avg_passed_tests: number;
    difficulty: string;
  }>;
  school_stats: Array<{
    school: string;
    contestant_count: number;
    avg_score: number;
    max_score: number;
    min_score: number;
    top_rank: number;
  }>;
  verdict_counts: Record<string, number>;
  language_counts: Record<string, number>;
}

export default function ReportsPage() {
  const { activeContest } = useContest();
  const { notify } = useToast();
  const [data, setData] = useState<ReportData | null>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    if (!activeContest) {
      setData(null);
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const res = await apiFetch<ReportData>(`/api/contests/${activeContest.id}/reports`);
      setData(res);
    } catch (err) {
      notify("error", "Không thể tải báo cáo thống kê", err instanceof Error ? err.message : "");
    } finally {
      setLoading(false);
    }
  }, [activeContest, notify]);

  useEffect(() => {
    load();
  }, [load]);

  if (!activeContest) {
    return (
      <EmptyState
        icon={<BarChart3 className="h-6 w-6" />}
        title="Chưa chọn kỳ thi"
        description="Vui lòng chọn kỳ thi để xem báo cáo và thống kê."
      />
    );
  }

  if (loading) return <LoadingState message="Đang tổng hợp báo cáo và phân tích dữ liệu..." />;
  if (!data) return null;

  const { summary } = data;

  return (
    <div className="space-y-5">
      <PageHeader
        title="Báo cáo & Thống kê kỳ thi"
        subtitle={`Kỳ thi: ${data.contest_name} · Phân tích độ khó, phổ điểm, thống kê trường/đơn vị và xuất biên bản chấm.`}
        actions={
          <>
            <Button
              variant="secondary"
              size="sm"
              onClick={() =>
                apiDownload(
                  `/api/contests/${activeContest.id}/reports/export/excel`,
                  `BaoCao_${activeContest.code}.xlsx`
                )
              }
            >
              <Download className="h-4 w-4" /> Xuất Excel
            </Button>
            <Button
              variant="secondary"
              size="sm"
              onClick={() =>
                apiDownload(
                  `/api/contests/${activeContest.id}/reports/export/pdf`,
                  `BienBan_${activeContest.code}.pdf`
                )
              }
            >
              <Download className="h-4 w-4" /> Biên bản PDF
            </Button>
            <Button size="sm" onClick={() => window.print()}>
              <Printer className="h-4 w-4" /> In báo cáo
            </Button>
          </>
        }
      />

      {/* Summary KPIs */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <Card className="p-4">
          <div className="flex items-center justify-between text-[#78716C] text-[13.5px]">
            <span>Điểm trung bình</span>
            <TrendingUp className="h-4 w-4 text-[#9B3F26]" />
          </div>
          <div className="mt-2 text-[26px] font-bold text-[#9B3F26] tabular-nums">
            {summary.avg_score}
            <span className="text-[14px] font-normal text-[#78716C]"> / {summary.max_possible_score}</span>
          </div>
          <div className="text-[12.5px] text-[#78716C]">Trung vị: {summary.median_score}</div>
        </Card>

        <Card className="p-4">
          <div className="flex items-center justify-between text-[#78716C] text-[13.5px]">
            <span>Điểm cao nhất</span>
            <Award className="h-4 w-4 text-[#16A34A]" />
          </div>
          <div className="mt-2 text-[26px] font-bold text-[#16A34A] tabular-nums">{summary.max_score}</div>
          <div className="text-[12.5px] text-[#78716C]">Thấp nhất: {summary.min_score}</div>
        </Card>

        <Card className="p-4">
          <div className="flex items-center justify-between text-[#78716C] text-[13.5px]">
            <span>Tổng thí sinh</span>
            <Users className="h-4 w-4 text-[#2563EB]" />
          </div>
          <div className="mt-2 text-[26px] font-bold text-[#292524] tabular-nums">
            {summary.total_contestants}
          </div>
          <div className="text-[12.5px] text-[#78716C]">{summary.total_submissions} lượt bài nộp</div>
        </Card>

        <Card className="p-4">
          <div className="flex items-center justify-between text-[#78716C] text-[13.5px]">
            <span>Số trường / đơn vị</span>
            <School className="h-4 w-4 text-[#D97706]" />
          </div>
          <div className="mt-2 text-[26px] font-bold text-[#292524] tabular-nums">
            {data.school_stats.length}
          </div>
          <div className="text-[12.5px] text-[#78716C]">{summary.total_problems} bài thi</div>
        </Card>
      </div>

      {/* Score distribution */}
      <Card className="p-5">
        <h2 className="text-[17px] font-bold text-[#292524] mb-3.5">Phân bố điểm toàn kỳ thi</h2>
        <div className="h-[260px] w-full">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={data.score_distribution} margin={{ top: 8, right: 16, left: -12, bottom: 4 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#DED9CE" vertical={false} />
              <XAxis dataKey="range" tick={{ fill: "#78716C", fontSize: 13 }} />
              <YAxis allowDecimals={false} tick={{ fill: "#78716C", fontSize: 13 }} />
              <Tooltip
                contentStyle={{ backgroundColor: "#FFFFFF", borderColor: "#DED9CE", borderRadius: 8 }}
              />
              <Bar dataKey="count" name="Số thí sinh" fill="#9B3F26" radius={[6, 6, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </Card>

      {/* Problem difficulty analytics */}
      <Card className="overflow-hidden">
        <div className="px-5 py-4 border-b border-[#DED9CE]">
          <h2 className="text-[17px] font-bold text-[#292524]">Phân tích từng bài thi & Độ khó</h2>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-[14.5px] border-collapse">
            <thead className="bg-[#F8F7F2] border-b border-[#DED9CE] text-left text-[#78716C]">
              <tr>
                <th className="py-3 px-4 font-semibold">Mã bài</th>
                <th className="py-3 px-3 font-semibold">Tên bài</th>
                <th className="py-3 px-3 font-semibold text-right">Điểm tối đa</th>
                <th className="py-3 px-3 font-semibold text-right">Bài nộp</th>
                <th className="py-3 px-3 font-semibold text-right">Đạt tối đa (AC)</th>
                <th className="py-3 px-3 font-semibold text-right">Tỉ lệ AC</th>
                <th className="py-3 px-3 font-semibold text-right">Điểm TB</th>
                <th className="py-3 px-4 font-semibold text-center">Độ khó</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#DED9CE]">
              {data.problem_stats.map((p) => (
                <tr key={p.problem_id} className="hover:bg-[#F8F7F2]/60">
                  <td className="py-2.5 px-4 font-mono font-semibold text-[#9B3F26]">{p.code}</td>
                  <td className="py-2.5 px-3 font-medium">{p.title}</td>
                  <td className="py-2.5 px-3 text-right tabular-nums">{p.max_score}</td>
                  <td className="py-2.5 px-3 text-right tabular-nums">{p.submitted_count}</td>
                  <td className="py-2.5 px-3 text-right tabular-nums text-[#16A34A] font-semibold">
                    {p.ac_count}
                  </td>
                  <td className="py-2.5 px-3 text-right tabular-nums">{p.ac_rate}%</td>
                  <td className="py-2.5 px-3 text-right tabular-nums font-semibold">{p.avg_score}</td>
                  <td className="py-2.5 px-4 text-center">
                    <span
                      className={`rounded-[6px] px-2.5 py-0.5 text-[12.5px] font-semibold ${
                        p.difficulty === "Dễ"
                          ? "bg-[#ECFDF3] text-[#16A34A]"
                          : p.difficulty === "Trung bình"
                          ? "bg-[#FFFBEB] text-[#D97706]"
                          : "bg-[#FEF2F2] text-[#DC2626]"
                      }`}
                    >
                      {p.difficulty}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>

      {/* School / Organization stats */}
      <Card className="overflow-hidden">
        <div className="px-5 py-4 border-b border-[#DED9CE]">
          <h2 className="text-[17px] font-bold text-[#292524]">Thống kê theo Trường / Đơn vị</h2>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-[14.5px] border-collapse">
            <thead className="bg-[#F8F7F2] border-b border-[#DED9CE] text-left text-[#78716C]">
              <tr>
                <th className="py-3 px-4 font-semibold">Trường / Đơn vị</th>
                <th className="py-3 px-3 font-semibold text-right">Số thí sinh</th>
                <th className="py-3 px-3 font-semibold text-right">Điểm trung bình</th>
                <th className="py-3 px-3 font-semibold text-right">Cao nhất</th>
                <th className="py-3 px-3 font-semibold text-right">Thấp nhất</th>
                <th className="py-3 px-4 font-semibold text-center">Hạng cao nhất</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#DED9CE]">
              {data.school_stats.map((s) => (
                <tr key={s.school} className="hover:bg-[#F8F7F2]/60">
                  <td className="py-2.5 px-4 font-medium">{s.school}</td>
                  <td className="py-2.5 px-3 text-right tabular-nums">{s.contestant_count}</td>
                  <td className="py-2.5 px-3 text-right tabular-nums font-bold text-[#9B3F26]">
                    {s.avg_score}
                  </td>
                  <td className="py-2.5 px-3 text-right tabular-nums text-[#16A34A]">{s.max_score}</td>
                  <td className="py-2.5 px-3 text-right tabular-nums text-[#78716C]">{s.min_score}</td>
                  <td className="py-2.5 px-4 text-center font-semibold tabular-nums">#{s.top_rank}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
}
