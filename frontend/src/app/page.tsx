"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  Trophy,
  Users,
  BookOpen,
  FileCode2,
  Clock,
  CheckCircle2,
  Loader2,
  Server,
  Activity,
  RefreshCw,
  AlertTriangle,
  PlayCircle,
} from "lucide-react";
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  ResponsiveContainer,
  CartesianGrid,
} from "recharts";
import { API_BASE, apiFetch, formatDateTime, getStoredToken } from "@/lib/api";
import { useContest } from "@/contexts/ContestContext";
import { useAuth } from "@/contexts/AuthContext";
import {
  Button,
  Card,
  ErrorState,
  LoadingState,
  PageHeader,
  VerdictBadge,
} from "@/components/ui/Primitives";
import type { WorkerInfo } from "@/lib/types";

interface DashboardData {
  total_contests: number;
  contest: {
    id: string;
    code: string;
    name: string;
    mode: string;
    status: string;
    is_locked: boolean;
    is_published: boolean;
    total_score: number;
  } | null;
  stats: {
    contestants: number;
    problems: number;
    total_submissions: number;
    pending: number;
    judging: number;
    graded: number;
    completion_rate: number;
    stale_count: number;
  };
  verdict_stats: Record<string, number>;
  score_distribution: Array<{ range: string; count: number }>;
  recent_activity: Array<{
    id: string;
    username: string;
    action: string;
    message: string;
    severity: string;
    created_at: string;
  }>;
  queue: {
    queue_length: number;
    is_paused: boolean;
    workers: WorkerInfo[];
    online_workers: number;
    total_workers: number;
  };
}

export default function DashboardPage() {
  const { activeContest } = useContest();
  const { hasRole } = useAuth();
  const [data, setData] = useState<DashboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    setError("");
    try {
      const qs = activeContest ? `?contest_id=${activeContest.id}` : "";
      const res = await apiFetch<DashboardData>(`/api/dashboard${qs}`);
      setData(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Không thể tải dữ liệu tổng quan.");
    } finally {
      setLoading(false);
    }
  }, [activeContest]);

  useEffect(() => {
    load();
  }, [load]);

  // Live SSE updates from backend Redis Pub/Sub
  useEffect(() => {
    const token = getStoredToken();
    if (!token) return;
    const qs = new URLSearchParams({ token });
    if (activeContest?.id) qs.set("contest_id", activeContest.id);
    const es = new EventSource(`${API_BASE}/api/judging/stream?${qs.toString()}`);
    const onUpdate = () => load();
    es.addEventListener("judge_started", onUpdate);
    es.addEventListener("judge_completed", onUpdate);
    es.addEventListener("queue_updated", onUpdate);
    return () => es.close();
  }, [activeContest?.id, load]);

  if (loading && !data) {
    return <LoadingState message="Đang tổng hợp số liệu thực tế từ hệ thống..." />;
  }
  if (error) {
    return <ErrorState message={error} onRetry={load} />;
  }
  if (!data) return null;

  const { stats, verdict_stats, score_distribution, recent_activity, queue } = data;
  const keyVerdicts = ["AC", "PC", "WA", "TLE", "MLE", "CE", "RE", "IE"];

  return (
    <div className="space-y-5">
      <PageHeader
        title="Tổng quan hệ thống"
        subtitle={
          data.contest
            ? `Kỳ thi đang theo dõi: ${data.contest.name} (${data.contest.code})`
            : "Chưa có kỳ thi nào được chọn."
        }
        actions={
          <>
            <Button variant="secondary" size="sm" onClick={load}>
              <RefreshCw className="h-4 w-4" /> Làm mới
            </Button>
            {hasRole("teacher") ? (
              <Link href="/judging">
                <Button size="sm">
                  <PlayCircle className="h-4 w-4" /> Điều khiển chấm bài
                </Button>
              </Link>
            ) : (
              <Link href="/problems">
                <Button size="sm">
                  <BookOpen className="h-4 w-4" /> Vào làm bài thi ngay
                </Button>
              </Link>
            )}
          </>
        }
      />

      {stats.stale_count > 0 && hasRole("teacher") && (
        <div className="rounded-[10px] border border-[#FDE68A] bg-[#FFFBEB] px-4 py-3 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 text-[14.5px] text-[#92400e]">
            <AlertTriangle className="h-5 w-5 text-[#D97706] shrink-0" />
            <span>
              Có <strong>{stats.stale_count} bài nộp</strong> có kết quả cũ chưa đồng nhất với cấu hình hoặc bộ test mới nhất.
            </span>
          </div>
          <Link href="/judging">
            <Button variant="soft" size="sm">Đi tới chấm lại</Button>
          </Link>
        </div>
      )}

      {/* Primary KPI cards */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        <Card className="p-4">
          <div className="flex items-center justify-between text-[#78716C] text-[13.5px]">
            <span>Số lượng kỳ thi</span>
            <Trophy className="h-4 w-4 text-[#9B3F26]" />
          </div>
          <div className="mt-2 text-[26px] font-bold text-[#292524] tabular-nums">
            {data.total_contests}
          </div>
          <div className="text-[12.5px] text-[#78716C] mt-0.5">Toàn hệ thống</div>
        </Card>

        <Card className="p-4">
          <div className="flex items-center justify-between text-[#78716C] text-[13.5px]">
            <span>Thí sinh dự thi</span>
            <Users className="h-4 w-4 text-[#9B3F26]" />
          </div>
          <div className="mt-2 text-[26px] font-bold text-[#292524] tabular-nums">
            {stats.contestants}
          </div>
          <div className="text-[12.5px] text-[#78716C] mt-0.5">Trong kỳ thi hiện tại</div>
        </Card>

        <Card className="p-4">
          <div className="flex items-center justify-between text-[#78716C] text-[13.5px]">
            <span>Số lượng bài thi</span>
            <BookOpen className="h-4 w-4 text-[#9B3F26]" />
          </div>
          <div className="mt-2 text-[26px] font-bold text-[#292524] tabular-nums">
            {stats.problems}
          </div>
          <div className="text-[12.5px] text-[#78716C] mt-0.5">
            Tổng điểm: {data.contest?.total_score ?? 0}
          </div>
        </Card>

        <Card className="p-4">
          <div className="flex items-center justify-between text-[#78716C] text-[13.5px]">
            <span>Tỉ lệ hoàn thành chấm</span>
            <CheckCircle2 className="h-4 w-4 text-[#16A34A]" />
          </div>
          <div className="mt-2 text-[26px] font-bold text-[#16A34A] tabular-nums">
            {stats.completion_rate}%
          </div>
          <div className="w-full h-1.5 rounded-full bg-[#F3E5DD] mt-2 overflow-hidden">
            <div
              className="h-full bg-[#16A34A] rounded-full transition-all"
              style={{ width: `${Math.min(100, stats.completion_rate)}%` }}
            />
          </div>
        </Card>
      </div>

      {/* Submission Progress Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <Card className="p-4 flex items-center gap-3">
          <div className="h-10 w-10 rounded-[10px] bg-[#F3E5DD] text-[#9B3F26] flex items-center justify-center">
            <FileCode2 className="h-5 w-5" />
          </div>
          <div>
            <div className="text-[13px] text-[#78716C]">Tổng số bài nộp</div>
            <div className="text-[21px] font-bold tabular-nums">{stats.total_submissions}</div>
          </div>
        </Card>

        <Card className="p-4 flex items-center gap-3">
          <div className="h-10 w-10 rounded-[10px] bg-[#FFFBEB] text-[#D97706] flex items-center justify-center">
            <Clock className="h-5 w-5" />
          </div>
          <div>
            <div className="text-[13px] text-[#78716C]">Đang chờ chấm</div>
            <div className="text-[21px] font-bold tabular-nums text-[#D97706]">{stats.pending}</div>
          </div>
        </Card>

        <Card className="p-4 flex items-center gap-3">
          <div className="h-10 w-10 rounded-[10px] bg-[#EFF6FF] text-[#2563EB] flex items-center justify-center">
            <Loader2 className={`h-5 w-5 ${stats.judging > 0 ? "animate-spin" : ""}`} />
          </div>
          <div>
            <div className="text-[13px] text-[#78716C]">Đang chấm</div>
            <div className="text-[21px] font-bold tabular-nums text-[#2563EB]">{stats.judging}</div>
          </div>
        </Card>

        <Card className="p-4 flex items-center gap-3">
          <div className="h-10 w-10 rounded-[10px] bg-[#ECFDF3] text-[#16A34A] flex items-center justify-center">
            <CheckCircle2 className="h-5 w-5" />
          </div>
          <div>
            <div className="text-[13px] text-[#78716C]">Đã chấm xong</div>
            <div className="text-[21px] font-bold tabular-nums text-[#16A34A]">{stats.graded}</div>
          </div>
        </Card>
      </div>

      {/* Verdict breakdown + Score Distribution Chart */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <Card className="lg:col-span-5 p-5">
          <h2 className="text-[17px] font-bold text-[#292524] mb-3.5">
            Thống kê trạng thái kết quả
          </h2>
          <div className="grid grid-cols-2 gap-2.5">
            {keyVerdicts.map((code) => (
              <div
                key={code}
                className="flex items-center justify-between rounded-[8px] border border-[#DED9CE] bg-[#F8F7F2]/60 px-3 py-2.5"
              >
                <VerdictBadge verdict={code} compact />
                <span className="text-[18px] font-bold tabular-nums text-[#292524]">
                  {verdict_stats[code] ?? 0}
                </span>
              </div>
            ))}
          </div>
        </Card>

        <Card className="lg:col-span-7 p-5">
          <h2 className="text-[17px] font-bold text-[#292524] mb-3.5">
            Biểu đồ phân bố điểm thí sinh
          </h2>
          <div className="h-[250px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={score_distribution} margin={{ top: 8, right: 12, left: -12, bottom: 4 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#DED9CE" vertical={false} />
                <XAxis dataKey="range" tick={{ fill: "#78716C", fontSize: 13 }} />
                <YAxis allowDecimals={false} tick={{ fill: "#78716C", fontSize: 13 }} />
                <Tooltip
                  contentStyle={{
                    backgroundColor: "#FFFFFF",
                    borderColor: "#DED9CE",
                    borderRadius: 8,
                    fontSize: 13.5,
                  }}
                />
                <Bar dataKey="count" name="Số thí sinh" fill="#9B3F26" radius={[6, 6, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Card>
      </div>

      {/* Judge Workers + Recent Activity */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <Card className="lg:col-span-5 p-5">
          <div className="flex items-center justify-between mb-3.5">
            <h2 className="text-[17px] font-bold text-[#292524] flex items-center gap-2">
              <Server className="h-4.5 w-4.5 text-[#9B3F26]" />
              Máy chủ chấm & Hàng đợi
            </h2>
            <span
              className={`inline-flex items-center gap-1.5 rounded-[8px] px-2.5 py-0.5 text-[12.5px] font-semibold ${
                queue.online_workers > 0
                  ? "bg-[#ECFDF3] text-[#16A34A]"
                  : "bg-[#FEF2F2] text-[#DC2626]"
              }`}
            >
              <span
                className={`h-2 w-2 rounded-full ${
                  queue.online_workers > 0 ? "bg-[#16A34A]" : "bg-[#DC2626]"
                }`}
              />
              {queue.online_workers} máy trực tuyến
            </span>
          </div>

          <div className="grid grid-cols-2 gap-3 mb-4">
            <div className="rounded-[8px] border border-[#DED9CE] bg-[#F8F7F2] p-3">
              <div className="text-[12.5px] text-[#78716C]">Bài trong hàng đợi Redis</div>
              <div className="text-[20px] font-bold tabular-nums mt-0.5">{queue.queue_length}</div>
            </div>
            <div className="rounded-[8px] border border-[#DED9CE] bg-[#F8F7F2] p-3">
              <div className="text-[12.5px] text-[#78716C]">Trạng thái hàng đợi</div>
              <div className="text-[15px] font-semibold mt-1 text-[#292524]">
                {queue.is_paused ? "Đang tạm dừng" : "Đang hoạt động"}
              </div>
            </div>
          </div>

          <div className="space-y-2">
            {queue.workers.length === 0 ? (
              <p className="text-[14px] text-[#78716C]">
                Chưa có Judge Worker nào gửi tín hiệu heartbeat. Hãy khởi chạy tiến trình worker.
              </p>
            ) : (
              queue.workers.map((w) => (
                <div
                  key={w.worker_id}
                  className="flex items-center justify-between rounded-[8px] border border-[#DED9CE] px-3 py-2 text-[13.5px]"
                >
                  <div className="min-w-0">
                    <div className="font-mono font-medium text-[#292524] truncate">{w.worker_id}</div>
                    <div className="text-[12px] text-[#78716C]">
                      Sandbox: {w.sandbox_mode} · Đã chấm: {w.jobs_completed}
                    </div>
                  </div>
                  <span
                    className={`rounded-[6px] px-2 py-0.5 text-[12px] font-semibold shrink-0 ${
                      w.status === "online"
                        ? "bg-[#ECFDF3] text-[#16A34A]"
                        : w.status === "busy"
                        ? "bg-[#EFF6FF] text-[#2563EB]"
                        : w.status === "paused"
                        ? "bg-[#FFFBEB] text-[#D97706]"
                        : "bg-[#FEF2F2] text-[#DC2626]"
                    }`}
                  >
                    {w.status === "online"
                      ? "Sẵn sàng"
                      : w.status === "busy"
                      ? "Đang chấm"
                      : w.status === "paused"
                      ? "Tạm dừng"
                      : "Ngoại tuyến"}
                  </span>
                </div>
              ))
            )}
          </div>
        </Card>

        <Card className="lg:col-span-7 p-5">
          <div className="flex items-center justify-between mb-3.5">
            <h2 className="text-[17px] font-bold text-[#292524] flex items-center gap-2">
              <Activity className="h-4.5 w-4.5 text-[#9B3F26]" />
              Hoạt động gần đây
            </h2>
            {hasRole("teacher") && (
              <Link href="/logs" className="text-[13.5px] font-medium text-[#9B3F26] hover:underline">
                Xem toàn bộ nhật ký
              </Link>
            )}
          </div>
          {recent_activity.length === 0 ? (
            <p className="text-[14.5px] text-[#78716C]">Chưa có nhật ký hoạt động nào.</p>
          ) : (
            <div className="divide-y divide-[#DED9CE]">
              {recent_activity.map((a) => (
                <div key={a.id} className="py-2.5 flex items-start justify-between gap-3 text-[14px]">
                  <div className="min-w-0">
                    <span className="font-semibold text-[#292524]">{a.username}</span>{" "}
                    <span className="text-[#292524]">{a.message}</span>
                  </div>
                  <span className="text-[12.5px] text-[#78716C] shrink-0 tabular-nums">
                    {formatDateTime(a.created_at)}
                  </span>
                </div>
              ))}
            </div>
          )}
        </Card>
      </div>
    </div>
  );
}
